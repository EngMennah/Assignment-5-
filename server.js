require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json());

// 1. Database connection (credentials loaded from .env)
const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
};

const STORE_MANAGER_PASSWORD = process.env.STORE_MANAGER_PASSWORD;

let pool;

async function initDB() {
    pool = mysql.createPool(dbConfig);
    console.log('Connected to MySQL pool');
}

// 1) Create the required tables

async function createTables() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS Suppliers (
            SupplierID INT PRIMARY KEY AUTO_INCREMENT,
            SupplierName VARCHAR(100),
            ContactNumber VARCHAR(20)
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS Products (
            ProductID INT PRIMARY KEY AUTO_INCREMENT,
            ProductName VARCHAR(100),
            Price DECIMAL(10,2),
            StockQuantity INT,
            SupplierID INT,
            FOREIGN KEY (SupplierID) REFERENCES Suppliers(SupplierID)
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS Sales (
            SaleID INT PRIMARY KEY AUTO_INCREMENT,
            ProductID INT,
            QuantitySold INT,
            SaleDate DATE,
            FOREIGN KEY (ProductID) REFERENCES Products(ProductID)
        )
    `);

    console.log('Tables created (or already exist)');
}

// 2) Add "Category" column to Products

async function addCategoryColumn() {
    await pool.query(`ALTER TABLE Products ADD COLUMN Category VARCHAR(50)`);
}

// 3) Remove "Category" column from Products

async function removeCategoryColumn() {
    await pool.query(`ALTER TABLE Products DROP COLUMN Category`);
}

// 4) Change ContactNumber column to VARCHAR(15)

async function changeContactNumberType() {
    await pool.query(`ALTER TABLE Suppliers MODIFY ContactNumber VARCHAR(15)`);
}

// 5) Add NOT NULL constraint to ProductName

async function addNotNullConstraint() {
    await pool.query(`ALTER TABLE Products MODIFY ProductName VARCHAR(100) NOT NULL`);
}

// 6) Basic Inserts (supplier, 3 products, 1 sale)

async function basicInserts() {
    // a. Add supplier
    const [supplierResult] = await pool.query(
        `INSERT INTO Suppliers (SupplierName, ContactNumber) VALUES (?, ?)`,
        ['FreshFoods', '01001234567']
    );
    const supplierId = supplierResult.insertId;

    // b. Insert products
    const products = [
        ['Milk', 15.00, 50],
        ['Bread', 10.00, 30],
        ['Eggs', 20.00, 40],
    ];

    let milkId;
    for (const [name, price, stock] of products) {
        const [result] = await pool.query(
            `INSERT INTO Products (ProductName, Price, StockQuantity, SupplierID) VALUES (?, ?, ?, ?)`,
            [name, price, stock, supplierId]
        );
        if (name === 'Milk') milkId = result.insertId;
    }

    // c. Sale of 2 units of Milk on 2025-05-20

    await pool.query(
        `INSERT INTO Sales (ProductID, QuantitySold, SaleDate) VALUES (?, ?, ?)`,
        [milkId, 2, '2025-05-20']
    );
}

// 7) Update price of Bread to 25.00

async function updateBreadPrice() {
    await pool.query(
        `UPDATE Products SET Price = ? WHERE ProductName = ?`,
        [25.00, 'Bread']
    );
}

// 8) Delete product 'Eggs'

async function deleteEggs() {
    await pool.query(`DELETE FROM Products WHERE ProductName = ?`, ['Eggs']);
}

// 9) Total quantity sold for each product

async function totalQuantitySold() {
    const [rows] = await pool.query(`
        SELECT p.ProductName, SUM(s.QuantitySold) AS TotalSold
        FROM Sales s
        JOIN Products p ON s.ProductID = p.ProductID
        GROUP BY p.ProductName
    `);
    return rows;
}

// 10) Product with the highest stock

async function highestStockProduct() {
    const [rows] = await pool.query(`
        SELECT * FROM Products
        ORDER BY StockQuantity DESC
        LIMIT 1
    `);
    return rows[0];
}

// 11) Suppliers with names starting with 'F'

async function suppliersStartingWithF() {
    const [rows] = await pool.query(
        `SELECT * FROM Suppliers WHERE SupplierName LIKE ?`,
        ['F%']
    );
    return rows;
}

// 12) Products that have never been sold

async function productsNeverSold() {
    const [rows] = await pool.query(`
        SELECT p.*
        FROM Products p
        LEFT JOIN Sales s ON p.ProductID = s.ProductID
        WHERE s.SaleID IS NULL
    `);
    return rows;
}

// 13) All sales with product name and sale date

async function allSalesWithDetails() {
    const [rows] = await pool.query(`
        SELECT s.SaleID, p.ProductName, s.SaleDate, s.QuantitySold
        FROM Sales s
        JOIN Products p ON s.ProductID = p.ProductID
    `);
    return rows;
}

// 14) Create user "store_manager" - SELECT, INSERT, UPDATE on all tables

async function createStoreManagerUser() {
    await pool.query(
        `CREATE USER IF NOT EXISTS 'store_manager'@'localhost' IDENTIFIED BY ?`,
        [STORE_MANAGER_PASSWORD]
    );
    await pool.query(`GRANT SELECT, INSERT, UPDATE ON ${dbConfig.database}.* TO 'store_manager'@'localhost'`);
    await pool.query(`FLUSH PRIVILEGES`);
}

// 15) Revoke UPDATE permission from store_manager

async function revokeUpdateFromStoreManager() {
    await pool.query(`REVOKE UPDATE ON ${dbConfig.database}.* FROM 'store_manager'@'localhost'`);
    await pool.query(`FLUSH PRIVILEGES`);
}

// 16) Grant DELETE permission on Sales table only

async function grantDeleteOnSales() {
    await pool.query(`GRANT DELETE ON ${dbConfig.database}.Sales TO 'store_manager'@'localhost'`);
    await pool.query(`FLUSH PRIVILEGES`);
}

app.post('/setup/tables', async (req, res) => {
    await createTables();
    res.send('Tables created');
});

app.post('/setup/inserts', async (req, res) => {
    await basicInserts();
    res.send('Basic inserts done');
});

app.put('/products/bread-price', async (req, res) => {
    await updateBreadPrice();
    res.send('Bread price updated');
});

app.delete('/products/eggs', async (req, res) => {
    await deleteEggs();
    res.send('Eggs deleted');
});

app.get('/reports/total-sold', async (req, res) => {
    res.json(await totalQuantitySold());
});

app.get('/reports/highest-stock', async (req, res) => {
    res.json(await highestStockProduct());
});

app.get('/suppliers/starting-with-f', async (req, res) => {
    res.json(await suppliersStartingWithF());
});

app.get('/products/never-sold', async (req, res) => {
    res.json(await productsNeverSold());
});

app.get('/sales/details', async (req, res) => {
    res.json(await allSalesWithDetails());
});

async function runAll() {
    await initDB();
    await createTables();
    await addCategoryColumn();
    await removeCategoryColumn();
    await changeContactNumberType();
    await addNotNullConstraint();
    await basicInserts();
    await updateBreadPrice();
    await deleteEggs();

    console.log('Total sold:', await totalQuantitySold());
    console.log('Highest stock:', await highestStockProduct());
    console.log('Suppliers starting with F:', await suppliersStartingWithF());
    console.log('Never sold:', await productsNeverSold());
    console.log('Sales details:', await allSalesWithDetails());

    await createStoreManagerUser();
    await revokeUpdateFromStoreManager();
    await grantDeleteOnSales();

    console.log('All Part 3 tasks executed successfully.');
}


const PORT = 3000;
initDB().then(() => {
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
     runAll().catch(console.error);
});

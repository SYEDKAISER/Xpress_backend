const mysql = require('mysql2');
const bcrypt = require('bcrypt');
require('dotenv').config();

// Create connection without database first to ensure it exists
const initialPool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

const initialPromisePool = initialPool.promise();

// Create database if it doesn't exist
initialPromisePool.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\``)
  .then(() => {
    console.log(`Database ${process.env.DB_NAME} ensured.`);
  })
  .catch(err => {
    console.error('Error creating database:', err);
  });

// Create actual connection pool with database selected
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

const promisePool = pool.promise();

// Initialize tables
const createTables = async () => {
    try {
        // Users Table
        await promisePool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role ENUM('user', 'admin') DEFAULT 'user',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Submissions Table
        await promisePool.query(`
            CREATE TABLE IF NOT EXISTS submissions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT,
                institute_name VARCHAR(255) NOT NULL,
                contact_name VARCHAR(255) NOT NULL,
                contact_email VARCHAR(255) NOT NULL,
                contact_phone VARCHAR(50) NOT NULL,
                design_file_path VARCHAR(255),
                csv_file_path VARCHAR(255),
                total_cards INT DEFAULT 0,
                status ENUM('pending', 'processing', 'completed') DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
            );
        `);
        
        // Students Table
        await promisePool.query(`
            CREATE TABLE IF NOT EXISTS students (
                id INT AUTO_INCREMENT PRIMARY KEY,
                submission_id INT NOT NULL,
                student_name VARCHAR(255) NOT NULL,
                roll_number VARCHAR(100),
                class_name VARCHAR(100),
                blood_group VARCHAR(10),
                dob DATE,
                address TEXT,
                phone_number VARCHAR(50),
                photo_filename VARCHAR(255),
                photo_file_path VARCHAR(255),
                FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
            );
        `);

        // Submission Photos Table (to store all uploaded photos)
        await promisePool.query(`
            CREATE TABLE IF NOT EXISTS submission_photos (
                id INT AUTO_INCREMENT PRIMARY KEY,
                submission_id INT NOT NULL,
                original_name VARCHAR(255) NOT NULL,
                file_path VARCHAR(255) NOT NULL,
                FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
            );
        `);

        // Create default admin user if not exists
        const [adminRows] = await promisePool.query('SELECT * FROM users WHERE email = ?', ['admin@xpressprints.com']);
        if (adminRows.length === 0) {
            const hashedPassword = await bcrypt.hash('admin123', 10);
            await promisePool.query(
                'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
                ['Admin User', 'admin@xpressprints.com', hashedPassword, 'admin']
            );
            console.log("Default admin account created: admin@xpressprints.com / admin123");
        }

        console.log("Database tables initialized successfully.");
    } catch (err) {
        console.error("Error initializing tables:", err);
    }
};

// Check connection and init tables
promisePool.getConnection()
  .then(connection => {
    console.log('Successfully connected to MySQL database');
    createTables();
    connection.release();
  })
  .catch(err => {
    console.error('Error connecting to MySQL database:', err);
  });

module.exports = promisePool;

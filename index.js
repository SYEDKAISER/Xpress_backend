const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from uploads directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Ensure uploads directory exists
const uploadDirs = ['uploads', 'uploads/designs', 'uploads/csvs', 'uploads/photos'];
uploadDirs.forEach(dir => {
    const dirPath = path.join(__dirname, dir);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
});

// Import Routes
const authRoutes = require('./routes/auth');
const submissionsRoutes = require('./routes/submissions');
app.use('/api/auth', authRoutes);
app.use('/api/submissions', submissionsRoutes);

// Base route
app.get('/', (req, res) => {
  res.send('XpressPrints API is running');
});

// Start Server
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
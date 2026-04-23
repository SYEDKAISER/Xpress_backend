const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const csv = require('csv-parser');
const db = require('../db');
const archiver = require('archiver');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// Set up Multer storage
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        let dest = 'uploads/';
        if (file.fieldname === 'design') dest += 'designs/';
        else if (file.fieldname === 'csv') dest += 'csvs/';
        else if (file.fieldname === 'photos') dest += 'photos/';
        cb(null, dest);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });

// Define upload fields
const cpUpload = upload.fields([
    { name: 'design', maxCount: 1 },
    { name: 'csv', maxCount: 1 },
    { name: 'photos', maxCount: 500 } // Allow up to 500 photos
]);

// POST /api/submissions - Create a new submission (Requires Login)
router.post('/', verifyToken, cpUpload, async (req, res) => {
    try {
        const { institute_name, contact_name, contact_email, contact_phone } = req.body;
        const userId = req.user.id;
        
        if (!req.files['design'] || !req.files['csv']) {
            return res.status(400).json({ error: 'Design and CSV files are required.' });
        }

        const designFile = req.files['design'][0];
        const csvFile = req.files['csv'][0];
        const photoFiles = req.files['photos'] || [];

        // Insert into submissions table
        const [result] = await db.query(
            `INSERT INTO submissions (user_id, institute_name, contact_name, contact_email, contact_phone, design_file_path, csv_file_path) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [userId, institute_name, contact_name, contact_email, contact_phone, designFile.path, csvFile.path]
        );
        const submissionId = result.insertId;

        // Save all uploaded photos to submission_photos table
        for (const photo of photoFiles) {
            await db.query(
                `INSERT INTO submission_photos (submission_id, original_name, file_path) VALUES (?, ?, ?)`,
                [submissionId, photo.originalname, photo.path]
            );
        }

        // Process CSV
        const students = [];
        fs.createReadStream(csvFile.path)
            .pipe(csv())
            .on('data', (row) => {
                students.push(row);
            })
            .on('end', async () => {
                // Update total cards
                await db.query(`UPDATE submissions SET total_cards = ? WHERE id = ?`, [students.length, submissionId]);

                // Insert students
                for (const student of students) {
                    // Match photo logic for individual student record (optional, mostly for display)
                    const expectedPhotoName = student.photo_filename || student.student_name + '.jpg';
                    const matchedPhoto = photoFiles.find(p => p.originalname === expectedPhotoName);
                    const photoPath = matchedPhoto ? matchedPhoto.path : null;
                    const photoFilenameToStore = matchedPhoto ? matchedPhoto.filename : null;

                    await db.query(
                        `INSERT INTO students (submission_id, student_name, roll_number, class_name, blood_group, dob, address, phone_number, photo_filename, photo_file_path)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            submissionId, 
                            student.student_name || student.name || 'Unknown', 
                            student.roll_number || student.roll || null, 
                            student.class_name || student.class || null, 
                            student.blood_group || null, 
                            student.dob || null, 
                            student.address || null, 
                            student.phone_number || student.phone || null,
                            photoFilenameToStore,
                            photoPath
                        ]
                    );
                }

                res.status(201).json({ message: 'Submission created successfully', submissionId });
            });

    } catch (error) {
        console.error('Error creating submission:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/submissions - Get all submissions (Admin Only)
router.get('/', verifyToken, requireAdmin, async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM submissions ORDER BY created_at DESC');
        res.json(rows);
    } catch (error) {
        console.error('Error fetching submissions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /api/submissions/:id/status - Update submission status (Admin Only)
router.put('/:id/status', verifyToken, requireAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['pending', 'processing', 'completed'];
        
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }

        await db.query('UPDATE submissions SET status = ? WHERE id = ?', [status, req.params.id]);
        res.json({ message: 'Status updated successfully', status });
    } catch (error) {
        console.error('Error updating status:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/submissions/my-orders - Get logged-in user's submissions
router.get('/my-orders', verifyToken, async (req, res) => {
    try {
        const userId = req.user.id;
        const [rows] = await db.query('SELECT * FROM submissions WHERE user_id = ? ORDER BY created_at DESC', [userId]);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching user submissions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/submissions/:id - Get a specific submission (Admin Only)
router.get('/:id', verifyToken, requireAdmin, async (req, res) => {
    try {
        const [submissions] = await db.query('SELECT * FROM submissions WHERE id = ?', [req.params.id]);
        if (submissions.length === 0) {
            return res.status(404).json({ error: 'Submission not found' });
        }
        
        const [students] = await db.query('SELECT * FROM students WHERE submission_id = ?', [req.params.id]);
        const [photos] = await db.query('SELECT * FROM submission_photos WHERE submission_id = ?', [req.params.id]);
        
        res.json({
            ...submissions[0],
            students,
            photos
        });
    } catch (error) {
        console.error('Error fetching submission:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/submissions/:id/download - Download a ZIP of the submission files (Admin Only)
// NOTE: Using query param for token instead of header since it's an anchor tag download
router.get('/:id/download', async (req, res) => {
    try {
        // Simple token verification for download links
        const token = req.query.token;
        if (!token) return res.status(403).send('Token required');
        
        const decoded = require('jsonwebtoken').verify(token, process.env.JWT_SECRET || 'supersecret_xpressprints_key');
        if (decoded.role !== 'admin') return res.status(403).send('Admin required');

        const submissionId = req.params.id;
        const [submissions] = await db.query('SELECT * FROM submissions WHERE id = ?', [submissionId]);
        
        if (submissions.length === 0) {
            return res.status(404).send('Submission not found');
        }
        
        const submission = submissions[0];
        const [photos] = await db.query('SELECT * FROM submission_photos WHERE submission_id = ?', [submissionId]);

        const archive = archiver('zip', { zlib: { level: 9 } });
        
        res.attachment(`submission_${submissionId}.zip`);
        archive.pipe(res);

        // Add design
        if (submission.design_file_path && fs.existsSync(submission.design_file_path)) {
            archive.file(submission.design_file_path, { name: path.basename(submission.design_file_path) });
        }

        // Add CSV
        if (submission.csv_file_path && fs.existsSync(submission.csv_file_path)) {
            archive.file(submission.csv_file_path, { name: path.basename(submission.csv_file_path) });
        }

        // Add ALL uploaded Photos
        photos.forEach(photo => {
            if (photo.file_path && fs.existsSync(photo.file_path)) {
                // Keep original extension or just use original name
                archive.file(photo.file_path, { name: `photos/${photo.original_name}` });
            }
        });

        archive.finalize();
    } catch (error) {
        console.error('Error creating zip:', error);
        res.status(500).send('Internal server error');
    }
});

module.exports = router;

const db = require('./db');
async function reset() {
    try {
        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        await db.query('DROP TABLE IF EXISTS students');
        await db.query('DROP TABLE IF EXISTS submission_photos');
        await db.query('DROP TABLE IF EXISTS submissions');
        await db.query('DROP TABLE IF EXISTS users');
        await db.query('SET FOREIGN_KEY_CHECKS = 1');
        console.log('Tables dropped successfully. Restarting the backend will recreate them.');
        process.exit(0);
    } catch(err) {
        console.error(err);
        process.exit(1);
    }
}
reset();

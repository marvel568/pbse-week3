// Receives the Auth0 subject from the verified access token
async function findStudentByAuth0Subject(db, auth0Subject) {
    // Searches the students table for the matching account
    // Returns the internal student_id, such as S0001
    // Returns null if the Auth0 account has no student mapping
    const [rows] = await db.execute(
        `SELECT student_id AS studentId
        FROM students
        WHERE auth0_subject = ?
        LIMIT 1`,
        [auth0Subject]
    );

    return rows[0] || null;
}

module.exports = { findStudentByAuth0Subject };
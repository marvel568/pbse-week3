// Layer 3 ownership predicates, one per resource
// Responsibility: Answers "may this principal access this object?"
// Why it is separate: Ownership rules can be read without reading 
// handlers, and tested without HTTP.

const { findStudentByAuth0Subject } = require("../store/student");

// Identify administrators using their existing Auth0 permission
function isAdmin(principal) {
    return principal?.scopes?.includes("reservations:manage") ?? false;
}

// Check whether the authenticated user may access a reservation
async function mayReadReservation(db, principal, reservation) {
    if (!principal || !reservation) {
        return false;
    }

    // Administrators can access every reservation
    if (isAdmin(principal)) {
        return true;
    }

    // Only registered student accounts can access student-owned reservations
    if (principal.kind !== "user") {
        return false;
    }

    const student = await findStudentByAuth0Subject(
        db,
        principal.subject
    );

    return Boolean(
        student && student.studentId === reservation.studentId
    );
}

module.exports = {
    isAdmin,
    mayReadReservation
};
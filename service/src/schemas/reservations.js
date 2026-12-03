const uuidPattern = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const roomIdPattern = /^room\_[A-Za-z0-9]{3,}$/;
const reservationIdPattern = /^res\_[A-Za-z0-9]{3,}$/;
const rfc3339Pattern = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;


function validateIdempotencyKey(key) {
    if (!key) return "Idempotency-Key header is required";
    if (!uuidPattern.test(key)) return "Idempotency-Key must be a UUID";
    return null;
}


function validateReservationId(id) {
    return typeof id === "string" && reservationIdPattern.test(id);
}


function isRfc3339DateTime(value) {
    if (typeof value !== "string") return false;

    const match = rfc3339Pattern.exec(value);
    if (!match || Number.isNaN(Date.parse(value))) return false;

    const [, year, month, day] = match;

    const calendarDate = new Date(
        Date.UTC(Number(year), Number(month) - 1, Number(day))
    );

    return calendarDate.getUTCFullYear() === Number(year) &&
        calendarDate.getUTCMonth() === Number(month) - 1 &&
        calendarDate.getUTCDate() === Number(day);
}


function structuralErrors(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return [{
            name: "body",
            reason: "Request body must be a JSON object."
        }];
    }

    const errors = [];

    if (typeof body.roomId !== "string" || !roomIdPattern.test(body.roomId)) {
        errors.push({
            name: "roomId",
            reason: "Room ID is required and must match the room identifier format."
        });
    }

    // studentId is obtained from the logged-in account.
    // It is therefore not required in the request body.

    if (!isRfc3339DateTime(body.startTime)) {
        errors.push({
            name: "startTime",
            reason: "Start time is required and must be a valid RFC 3339 date-time."
        });
    }

    if (!isRfc3339DateTime(body.endTime)) {
        errors.push({
            name: "endTime",
            reason: "End time is required and must be a valid RFC 3339 date-time."
        });
    }

    return errors;
}


function semanticErrors(body) {
    const errors = [];

    const start = new Date(body.startTime);
    const end = new Date(body.endTime);

    if (end <= start) {
        errors.push({
            name: "endTime",
            reason: "End time must be after start time."
        });
    }

    return errors;
}


module.exports = {
    validateIdempotencyKey,
    validateReservationId,
    isRfc3339DateTime,
    structuralErrors,
    semanticErrors
};

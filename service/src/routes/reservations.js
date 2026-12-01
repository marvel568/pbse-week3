const express = require("express");
const crypto = require("crypto");
const {
  validateIdempotencyKey,
  validateReservationId,
  structuralErrors,
  semanticErrors
} = require("../schemas/reservations");
const { findRoom } = require("../store/rooms");
const { findStudentByAuth0Subject } = require("../store/students");
const {
  findReservationConflict,
  createReservation,
  findReservation,
  listReservations
} = require("../store/reservations");
const {
  createIdempotencyKey,
  findIdempotencyKeyForUpdate,
  saveIdempotencyResponse
} = require("../store/idempotency");
const { toReservation } = require("../representations/reservations");
const { sendProblem } = require("../problem");
const { requireScope } = require("../auth/require-scope");  // For permissions check

function createReservationRouter(db) {
  const router = express.Router();

  router.get("/", requireScope("reservations:read"), async (_req, res, next) => {
    try {
      // Read every persisted reservation before converting database rows to API objects.
      const reservations = await listReservations(db);
      // Return only the documented Reservation representation for each stored row.
      return res.status(200).json(reservations.map(toReservation));
    } catch (err) {
      // Delegate unexpected database failures to the global error handler.
      return next(err);
    }
  });

  router.get("/:reservationId", requireScope("reservations:read"), async (req, res, next) => {
    if (!validateReservationId(req.params.reservationId)) {
      return sendProblem(res, {
        status: 400,
        type: "https://api.example.com/problems/malformed-request",
        title: "The request could not be parsed",
        detail: "reservationId must match the reservation identifier format.",
        instance: req.originalUrl
      });
    }

    try {
      const reservation = await findReservation(db, req.params.reservationId);

      if (!reservation) {
        return sendProblem(res, {
          status: 404,
          type: "https://api.example.com/problems/not-found",
          title: "Resource not found",
          detail: "The requested reservation identifier does not exist.",
          instance: req.originalUrl
        });
      }

      return res.status(200).json(toReservation(reservation));
    } catch (err) {
      return next(err);
    }
  });

  router.post("/", requireScope("reservations:write"), async (req, res, next) => {
    const keyError = validateIdempotencyKey(req.get("Idempotency-Key"));
    if (keyError) {
      return sendProblem(res, {
        status: 400,
        type: "https://api.example.com/problems/malformed-request",
        title: "The request could not be parsed",
        detail: keyError,
        instance: req.originalUrl
      });
    }

    const shapeErrors = structuralErrors(req.body);
    if (shapeErrors.length) {
      return sendProblem(res, {
        status: 400,
        type: "https://api.example.com/problems/malformed-request",
        title: "The request could not be parsed",
        detail: "One or more fields did not match the documented shape.",
        instance: req.originalUrl,
        invalidFields: shapeErrors
      });
    }

    const meaningErrors = semanticErrors(req.body);
    if (meaningErrors.length) {
      return sendProblem(res, {
        status: 422,
        type: "https://api.example.com/problems/validation-failed",
        title: "One or more fields are invalid",
        detail: "The request was well-formed but cannot be used as given.",
        instance: req.originalUrl,
        invalidFields: meaningErrors
      });
    }

    const idempotencyKey = req.get("Idempotency-Key");

    let connection;
    let transactionStarted = false;

    try {
      const student = await findStudentByAuth0Subject(
        db,
        req.principal.subject
      );
      if (!student) {
        return sendProblem(res, {
          status: 403,
          type: "https://api.example.com/problems/student-not-registered",
          title: "Student account not registered",
          detail: "Your authenticated account is not associated with a registered student.",
          instance: req.originalUrl
        });
      }

      const requestHash = crypto
        .createHash("sha256")
        .update(JSON.stringify({
          roomId: req.body.roomId,
          studentId: student.studentId, //studentId: req.body.studentId,
          startTime: req.body.startTime,
          endTime: req.body.endTime
        }))
        .digest("hex");

      connection = await db.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;

      try {
        await createIdempotencyKey(connection, idempotencyKey, requestHash);
      } catch (err) {
        if (err.code !== "ER_DUP_ENTRY") throw err;

        const saved = await findIdempotencyKeyForUpdate(connection, idempotencyKey);

        if (!saved || saved.requestHash !== requestHash) {
          await connection.rollback();
          transactionStarted = false;
          return sendProblem(res, {
            status: 409,
            type: "https://api.example.com/problems/idempotency-key-reuse",
            title: "Idempotency key reused",
            detail: "This Idempotency-Key was previously used with a different request body.",
            instance: req.originalUrl
          });
        }

        await connection.rollback();
        transactionStarted = false;
        return res.status(saved.responseStatus)
          .location(saved.location)
          .json(JSON.parse(saved.responseBody));
      }

      const room = await findRoom(connection, req.body.roomId);

      if (!room) {
        await connection.rollback();
        transactionStarted = false;
        return sendProblem(res, {
          status: 422,
          type: "https://api.example.com/problems/validation-failed",
          title: "One or more fields are invalid",
          detail: "roomId does not refer to an existing room.",
          instance: req.originalUrl,
          invalidFields: ["roomId"]
        });
      }

      if (room.room_status !== "available") {
        await connection.rollback();
        transactionStarted = false;
        return sendProblem(res, {
          status: 409,
          type: "https://api.example.com/problems/outlet-closed",
          title: "Room is unavailable",
          detail: "The selected room is currently unavailable for reservation.",
          instance: req.originalUrl
        });
      }

      const conflict = await findReservationConflict(
        connection,
        req.body.roomId,
        req.body.startTime,
        req.body.endTime
      );

      if (conflict) {
        await connection.rollback();
        transactionStarted = false;
        return sendProblem(res, {
          status: 409,
          type: "https://api.example.com/problems/reservation-conflict",
          title: "Room is already reserved",
          detail: "The selected room is already reserved for the requested time.",
          instance: req.originalUrl
        });
      }

      const reservation = {
        id: `res_${crypto.randomBytes(4).toString("hex")}`,
        roomId: req.body.roomId,
        studentId: student.studentId, //studentId: req.body.studentId,
        status: "confirmed",
        startTime: req.body.startTime,
        endTime: req.body.endTime
      };

      const row = await createReservation(connection, reservation);
      const body = toReservation(row);
      // const location = `/reservations/${row.id}`;
      const location = `/v1/reservations/${row.id}`;

      await saveIdempotencyResponse(connection, idempotencyKey, {
        status: 201,
        body,
        location
      });

      await connection.commit();
      transactionStarted = false;
      return res.status(201).location(location).json(body);
    } catch (err) {
      if (transactionStarted) await connection.rollback();
      next(err);
    } finally {
      if (connection) connection.release();
    }
  });

  return router;
}

module.exports = { createReservationRouter };

function toMysqlDateTime(isoString) {
  const date = new Date(isoString);
  return date.toISOString().slice(0, 19).replace("T", " ");
}

async function findReservationConflict(db, roomId, startTime, endTime) {
  const [rows] = await db.execute(
    `SELECT id
       FROM reservations
      WHERE room_id = ?
        AND status IN ('confirmed', 'active')
        AND start_time < ?
        AND end_time > ?
      LIMIT 1`,
    [roomId, toMysqlDateTime(endTime), toMysqlDateTime(startTime)]
  );
  return rows[0] || null;
}

async function createReservation(db, reservation) {
  await db.execute(
    `INSERT INTO reservations
      (id, room_id, student_id, status, start_time, end_time, created_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    [
      reservation.id,
      reservation.roomId,
      reservation.studentId,
      reservation.status,
      toMysqlDateTime(reservation.startTime),
      toMysqlDateTime(reservation.endTime)
    ]
  );

  const [rows] = await db.execute(
    `SELECT id, room_id AS roomId, student_id AS studentId, status,
            start_time AS startTime, end_time AS endTime, created_at AS createdAt
       FROM reservations
      WHERE id = ?`,
    [reservation.id]
  );

  return rows[0];
}

async function findReservation(db, reservationId) {
  const [rows] = await db.execute(
    `SELECT id, room_id AS roomId, student_id AS studentId, status,
            start_time AS startTime, end_time AS endTime, created_at AS createdAt
       FROM reservations
      WHERE id = ?`,
    [reservationId]
  );

  return rows[0] || null;
}

// Encode the last reservation's creation time and ID into an opaque cursor
function encodeReservationCursor(row) {
  const cursorData = {
    createdAt: row.cursorCreatedAt,
    id: row.id
  };

  return Buffer.from(JSON.stringify(cursorData)).toString("base64url");
}

// Decode and validate a cursor received from the client
function decodeReservationCursor(cursor) {
  if (!cursor) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    );

    // Ensure the cursor contains the required fields
    if (
      typeof decoded.createdAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(decoded.createdAt) ||
      typeof decoded.id !== "string" ||
      !decoded.id
    ) {
      throw new Error();
    }

    return decoded;
  } catch {
    throw new Error("Invalid reservation cursor.");
  }
}

async function listReservations(
  db,
  { isAdmin, studentId, limit = 20, cursor }
) {
  // Validate the requested page size
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Reservation limit must be between 1 and 100.");
  }

  // Decode the cursor to determine where the next page begins
  const decodedCursor = decodeReservationCursor(cursor);

  // Base query: select reservations with field aliases matching the API representation
  // cursorCreatedAt provides a consistent database timestamp for cursor generation
  let query = `
    SELECT id, room_id AS roomId, student_id AS studentId, status,
           start_time AS startTime, end_time AS endTime,
           created_at AS createdAt,
           DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS cursorCreatedAt
      FROM reservations
  `;

  let conditions = [];
  let params = [];

  // Administrators can retrieve all reservations
  // Students are restricted to reservations associated with their own student ID
  if (!isAdmin) {
    // Prevent an unregistered student or missing student ID from retrieving all records
    if (!studentId) {
      throw new Error("A student ID is required to list reservations.");
    }

    // Apply ownership filtering directly in SQL
    conditions.push("student_id = ?");
    params.push(studentId);
  }

  // Apply cursor filtering to retrieve records after the previous page
  if (decodedCursor) {
    conditions.push(
      "(created_at > ? OR (created_at = ? AND id > ?))"
    );

    params.push(
      decodedCursor.createdAt,
      decodedCursor.createdAt,
      decodedCursor.id
    );
  }

  // Add WHERE only when at least one condition exists
  if (conditions.length > 0) {
    query += ` WHERE ${conditions.join(" AND ")}`;
  }

  // Keep the reservation ordering consistent for both students and administrators
  query += ` ORDER BY created_at ASC, id ASC`;

  // Fetch one extra record to determine whether another page exists
  query += ` LIMIT ?`;
  params.push(limit + 1);

  // Execute the query with its parameters
  const [rows] = await db.execute(query, params);

  // Check whether an additional page exists
  const hasNextPage = rows.length > limit;

  // Return only the requested number of reservations
  const items = rows.slice(0, limit);

  // Generate the next cursor using the final returned reservation
  const nextCursor = hasNextPage
    ? encodeReservationCursor(items[items.length - 1])
    : undefined;

  // Return the paginated result
  return {
    items,
    ...(nextCursor ? { nextCursor } : {})
  };
}

// Remove later
// async function listReservations(db, { isAdmin, studentId }) {
//   // Base query: select reservations with field aliases matching the API representation
//   let query = `
//     SELECT id, room_id AS roomId, student_id AS studentId, status,
//             start_time AS startTime, end_time AS endTime, created_at AS createdAt
//       FROM reservations
//     `;

//   let params = [];  // Store SQL parameters separately to safely pass user-provided values

//   // Administrators can retrieve all reservations
//   // Students are restricted to reservations associated with their own student ID
//   if (!isAdmin) {
//     // Prevent an unregistered student or missing student ID from retrieving all records
//     if (!studentId) {
//       throw new Error("A student ID is required to list reservations.");
//     }

//     // Apply ownership filtering directly in SQL
//     query += ` WHERE student_id = ?`;
//     params.push(studentId);
//   }

//   // Keep the reservation ordering consistent for both students and administrators
//   query += ` ORDER BY created_at ASC, id ASC`;

//   // Execute the query with its parameters and return only the permitted records
//   const [rows] = await db.execute(query, params);

//   return rows;
// }

module.exports = {
  findReservationConflict,
  createReservation,
  findReservation,
  listReservations
};

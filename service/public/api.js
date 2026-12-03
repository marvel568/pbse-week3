// Centralized API communication layer

// Read the API base URL from the application configuration.
// Falls back to the current origin for same-origin deployments.
const API_BASE_URL =
    window.APP_CONFIG?.API_BASE_URL || window.location.origin;

// Store cached responses and their ETags.
const apiCache = new Map();

// Clear cached API responses.
function clearApiCache() {
    apiCache.clear();
}


// Sends API requests with the Auth0 access token
async function apiFetch(url, options = {}) {

    let token;

    try {
        token = await auth0Client.getTokenSilently();
    } catch (err) {
        const error = new Error('Your session has expired. Please log in again.');
        error.status = 401;
        error.userMessage = error.message;
        throw error;
    }

    const method = (options.method || 'GET').toUpperCase();
    const requestUrl = `${API_BASE_URL}${url}`;
    const headers = new Headers(options.headers || {});

    headers.set('Authorization', `Bearer ${token}`);

    // Retrieve the cached response for this GET request.
    const cached = method === 'GET' ? apiCache.get(requestUrl) : null;

    // Send the previous ETag so the server can check whether the data changed.
    if (cached?.etag) {
        headers.set('If-None-Match', cached.etag);
    }

    const response = await fetch(requestUrl, {
        ...options,
        cache: 'no-store',
        credentials: 'same-origin',
        headers
    });

    // Reuse cached data when the server confirms that it has not changed.
    if (response.status === 304) {
        if (!cached) {
            throw new Error('Server returned 304 but no cached response was found.');
        }

        return cached.data;
    }

    if (!response.ok) {
        const error = new Error(`Request failed with HTTP ${response.status}`);
        error.status = response.status;

        // Parse the Problem Details response
        try {
            error.problem = await response.json();
        } catch (_) {
            error.problem = null;
        }

        // Extract field-specific validation errors
        error.fieldErrors = {};

        const invalidFields = error.problem?.invalidFields || [];

        if (Array.isArray(invalidFields)) {
            invalidFields.forEach(field => {

                // Handle field names returned as strings
                if (typeof field === 'string') {
                    error.fieldErrors[field] = 'This field is invalid.';
                }

                // Handle field names returned as objects
                else if (field.name || field.field) {
                    const name = field.name || field.field;

                    error.fieldErrors[name] =
                        field.reason || field.message || 'This field is invalid.';
                }

            });
        }

        // Handle HTTP status codes
        if (response.status === 401) {
            error.userMessage = 'Your session has expired. Please log in again.';
        } else if (response.status === 403) {
            error.userMessage = 'You do not have permission to perform this action.';
        } else if (response.status === 404) {
            error.userMessage = 'The requested resource could not be found.';
        } else if (response.status === 412) {
            error.userMessage =
                error.problem?.detail ||
                'This room has changed since you last loaded it. Its latest details have been refreshed.';
        } else if (response.status === 428) {
            error.userMessage =
                error.problem?.detail ||
                'Refresh the room details before updating its status.';
        } else if (response.status === 422) {
            error.userMessage =
                error.problem?.detail || 'Please correct the invalid information and try again.';
        } else {
            error.userMessage =
                error.problem?.detail || 'An unexpected error occurred.';
        }

        throw error;
    }

    // Clear cached responses after a successful write operation.
    if (method !== 'GET') {
        clearApiCache();
    }

    if (response.status === 204) return null;

    const text = await response.text();
    const data = text ? JSON.parse(text) : null;

    // Store the response data and ETag for future GET requests.
    if (method === 'GET') {
        const etag = response.headers.get('ETag');

        if (etag) {
            apiCache.set(requestUrl, {
                etag,
                data
            });
        }
    }

    return data;
}


// Domain-specific API functions

async function getRooms(params = {}) {
    const query = new URLSearchParams(params).toString();

    return apiFetch(`/v1/rooms${query ? `?${query}` : ''}`);
}

async function getRoom(roomId) {
    return apiFetch(`/v1/rooms/${encodeURIComponent(roomId)}`);
}

async function getReservations(params = {}) {
    const query = new URLSearchParams(params).toString();

    return apiFetch(`/v1/reservations${query ? `?${query}` : ''}`);
}

async function updateRoomStatus(roomId, status) {
    const roomUrl = `/v1/rooms/${encodeURIComponent(roomId)}`;
    const roomRequestUrl = `${API_BASE_URL}${roomUrl}`;

    // Use the ETag from the individual room response, not the room list.
    const cachedRoom = apiCache.get(roomRequestUrl);

    try {
        return await apiFetch(`/v1/rooms/${encodeURIComponent(roomId)}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(cachedRoom?.etag ? { 'If-Match': cachedRoom.etag } : {})
            },
            body: JSON.stringify({ status })
        });
    } catch (error) {
        // Refresh the room after a concurrent update conflict.
        if (error.status === 412) {
            try {
                error.latestRoom = await getRoom(roomId);
            } catch (_) {
                error.latestRoom = null;
            }
        }

        throw error;
    }
}

async function createReservation(reservation, idempotencyKey) {
    return apiFetch('/v1/reservations', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify(reservation)
    });
}

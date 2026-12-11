import session from 'express-session';

export class MySQLSessionStore extends session.Store {

    constructor(database) {

        super();

        if (
            !database ||
            typeof database.query !== 'function'
        ) {

            throw new Error(
                'A database connection is required'
            );
        }

        this.database = database;
    }

    get(sessionId, callback) {

        this.database.query(

            `SELECT session_data
             FROM aibit_sessions
             WHERE session_id = ?
             AND expires_at > ?`,

            [sessionId, Date.now()],

            (error, rows) => {

                if (error) {
                    return callback(error);
                }

                if (!rows.length) {
                    return callback(null, null);
                }

                try {

                    const data =
                        rows[0].session_data;

                    callback(
                        null,
                        typeof data === 'string'
                            ? JSON.parse(data)
                            : data
                    );

                } catch (error) {

                    callback(error);
                }
            }
        );
    }

    set(sessionId, data, callback = () => {}) {

        const expiresAt =
            data.cookie?.expires
                ? new Date(
                    data.cookie.expires
                ).getTime()
                : Date.now() + 8 * 60 * 60 * 1000;

        if (!Number.isFinite(expiresAt)) {

            return callback(
                new Error('Invalid session expiration')
            );
        }

        let serialized;

        try {

            serialized = JSON.stringify(data);

        } catch (error) {

            return callback(error);
        }

        this.database.query(

            `INSERT INTO aibit_sessions (
                session_id,
                session_data,
                expires_at
            )
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE
                session_data = ?,
                expires_at = ?`,

            [
                sessionId,
                serialized,
                expiresAt,
                serialized,
                expiresAt
            ],

            error => callback(error || null)
        );
    }

    destroy(sessionId, callback = () => {}) {

        this.database.query(

            `DELETE FROM aibit_sessions
             WHERE session_id = ?`,

            [sessionId],

            error => callback(error || null)
        );
    }

    touch(sessionId, data, callback = () => {}) {

        const expiresAt = data.cookie?.expires
            ? new Date(data.cookie.expires).getTime()
            : Date.now() + 8 * 60 * 60 * 1000;

        if (!Number.isFinite(expiresAt)) {
            return callback(
                new Error('Invalid session expiration')
            );
        }

        this.database.query(

            `UPDATE aibit_sessions
             SET expires_at = ?
             WHERE session_id = ?`,

            [expiresAt, sessionId],

            error => callback(error || null)
        );
    }

    clearExpired(callback = () => {}) {

        this.database.query(

            `DELETE FROM aibit_sessions
             WHERE expires_at <= ?`,

            [Date.now()],

            error => callback(error || null)
        );
    }
}
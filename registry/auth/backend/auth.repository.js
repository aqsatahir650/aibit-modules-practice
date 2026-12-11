export function createAuthRepository(database) {

    async function findUserById(userId) {

        const users = await query(
    
            `SELECT userId, username
             FROM users
             WHERE userId = ?`,
    
            [userId]
        );
    
        const user = users[0];
    
        if (!user) {
    
            return null;
        }
    
        return {
    
            id: String(user.userId),
    
            username: user.username,
    
            role: 'customer',
    
            permissions: []
        };
    }

    if (
        !database ||
        typeof database.query !== 'function'
    ) {
        throw new Error(
            'A compatible database connection is required'
        );
    }

    function query(sql, values) {

        return new Promise((resolve, reject) => {

            database.query(
                sql,
                values,
                (error, result) => {

                    if (error) {
                        reject(error);
                        return;
                    }

                    resolve(result);
                }
            );
        });
    }

    async function findUserByUsername(username) {

        const users = await query(
            `SELECT userId, username, password
             FROM users
             WHERE username = ?`,
            [username]
        );

        return users[0] || null;
    }

    async function createUser({
        username,
        passwordHash
    }) {

        return query(
            `INSERT INTO users (
                username,
                password
            )
            VALUES (?, ?)`,
            [username, passwordHash]
        );
    }

    return {

        findUserByUsername,
    
        findUserById,
    
        createUser
    };
}
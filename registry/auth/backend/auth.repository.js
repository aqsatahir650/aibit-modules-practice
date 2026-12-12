const CUSTOMER_ROLE = 'customer';

export function createAuthRepository(database) {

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

    async function resolveRoleAndPermissions(userId) {

        const rows = await query(

            `SELECT
                r.role_name AS roleName,
                p.permission_name AS permissionName
             FROM aibit_user_roles ur
             INNER JOIN aibit_roles r
                ON r.role_id = ur.role_id
             LEFT JOIN aibit_role_permissions rp
                ON rp.role_id = r.role_id
             LEFT JOIN aibit_permissions p
                ON p.permission_id = rp.permission_id
             WHERE ur.user_id = ?`,

            [userId]
        );

        if (!rows.length) {

            return {
                role: CUSTOMER_ROLE,
                permissions: ['auth.profile.read']
            };
        }

        const roles = [
            ...new Set(
                rows
                    .map(row => row.roleName)
                    .filter(Boolean)
            )
        ];

        const permissions = [
            ...new Set(
                rows
                    .map(row => row.permissionName)
                    .filter(Boolean)
            )
        ];

        const role = roles.includes('admin')
            ? 'admin'
            : (roles[0] || CUSTOMER_ROLE);

        return {
            role,
            permissions
        };
    }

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

        const identity =
            await resolveRoleAndPermissions(
                user.userId
            );

        return {
            id: String(user.userId),
            username: user.username,
            role: identity.role,
            permissions: identity.permissions
        };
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

    async function assignCustomerRole(userId) {

        const roles = await query(

            `SELECT role_id
             FROM aibit_roles
             WHERE role_name = ?`,

            [CUSTOMER_ROLE]
        );

        const role = roles[0];

        if (!role) {
            throw new Error(
                'Customer role is not configured'
            );
        }

        await query(

            `INSERT IGNORE INTO aibit_user_roles (
                user_id,
                role_id
            )
            VALUES (?, ?)`,

            [userId, role.role_id]
        );
    }

    async function createUser({
        username,
        passwordHash
    }) {

        const result = await query(

            `INSERT INTO users (
                username,
                password
            )
            VALUES (?, ?)`,

            [username, passwordHash]
        );

        const userId = result.insertId;

        if (!userId) {
            throw new Error(
                'Unable to create user account'
            );
        }

        await assignCustomerRole(userId);

        return {
            insertId: userId
        };
    }

    return {
        findUserByUsername,
        findUserById,
        createUser,
        assignCustomerRole
    };
}

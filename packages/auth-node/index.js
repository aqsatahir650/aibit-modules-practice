
const express = require('express');
const bcrypt = require('bcryptjs');

function createAuthModule({
    database,
    features = {}
}) {

    if (!database || typeof database.query !== 'function') {
        throw new Error('Database connection is required');
    }

    const router = express.Router();

    const config = {
        login: true,
        signup: true,
        ...features
    };

    function query(sql, values) {

        return new Promise((resolve, reject) => {

            database.query(sql, values, (error, result) => {

                if (error) {
                    reject(error);
                } else {
                    resolve(result);
                }

            });

        });
    }

    // Signup functionality
    if (config.signup === true) {

        router.post('/signup', async (req, res) => {

            try {

                const { username, password } = req.body || {};

                if (
                    typeof username !== 'string' ||
                    typeof password !== 'string' ||
                    !username.trim() ||
                    username.length > 100 ||
                    password.length < 8 ||
                    Buffer.byteLength(password, 'utf8') > 72
                ) {
                    return res.status(400).send(
                        'Invalid username or password'
                    );
                }

                const existingUsers = await query(
                    'SELECT userId FROM users WHERE username = ?',
                    [username.trim()]
                );

                if (existingUsers.length > 0) {

                    return res.status(409).send(
                        'User already exists'
                    );
                }

                const hashedPassword = await bcrypt.hash(
                    password,
                    12
                );

                await query(
                    'INSERT INTO users (username, password) VALUES (?, ?)',
                    [username.trim(), hashedPassword]
                );

                return res.status(200).send(
                    'Sign up successfull !'
                );

            } catch (error) {

                if (error.code === 'ER_DUP_ENTRY') {
                    return res.status(409).send(
                        'User already exists'
                    );
                }

                console.error('Signup failed:', error.code);

                return res.status(500).send(
                    'Error in signup'
                );
            }

        });
    }

    // Login functionality
    router.post('/login', async (req, res) => {

        try {

            const { username, password } = req.body || {};

            if (
                typeof username !== 'string' ||
                typeof password !== 'string' ||
                !username.trim() ||
                Buffer.byteLength(password, 'utf8') > 72
            ) {
                return res.status(400).send(
                    'Invalid credentials'
                );
            }

            const users = await query(
                'SELECT userId, username, password FROM users WHERE username = ?',
                [username.trim()]
            );

            if (users.length === 0) {

                return res.status(401).send(
                    'Username or password invalid'
                );
            }

            const user = users[0];

            const matchPassword = await bcrypt.compare(
                password,
                user.password
            );

            if (!matchPassword) {

                return res.status(401).send(
                    'Username or password invalid'
                );
            }

            return res.status(200).send(
                'Login successfull !'
            );

        } catch (error) {

            console.error('Login failed:', error.code);

            return res.status(500).send(
                'Error in login'
            );
        }

    });

    return {
        router
    };
}

module.exports = {
    createAuthModule
};

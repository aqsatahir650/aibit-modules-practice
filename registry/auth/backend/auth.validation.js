export function validateRegistration(body = {}) {

    const { username, password } = body || {};

    if (
        typeof username !== 'string' ||
        !username.trim() ||
        username.length > 100
    ) {
        return 'Invalid username';
    }

    if (
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return 'Password must contain at least 8 characters and no more than 72 UTF-8 bytes';
    }

    return null;
}

export function validateLogin(body = {}) {

    const { username, password } = body || {};

    if (
        typeof username !== 'string' ||
        !username.trim() ||
        username.length > 100 ||
        typeof password !== 'string' ||
        !password ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return 'Invalid credentials';
    }

    return null;
}
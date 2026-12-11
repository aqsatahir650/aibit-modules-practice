import bcrypt from 'bcryptjs';

export async function hashPassword(password) {

    if (
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {

        throw new Error(
            'Invalid password length'
        );
    }

    return bcrypt.hash(password, 12);
}

export async function verifyPassword(
    password,
    passwordHash
) {

    if (
        typeof password !== 'string' ||
        typeof passwordHash !== 'string' ||
        !password ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return false;
    }

    return bcrypt.compare(
        password,
        passwordHash
    );
}
import React from 'react';

import { createRoot } from 'react-dom/client';

import {
    Login,
    Register
} from '../../../registry/auth/frontend/index.js';

const config = {
    apiUrl: 'http://localhost:5000/auth',
    signupEnabled: true,
    signupPath: '/?page=register',
    loginPath: '/'
};

const params = new URLSearchParams(
    window.location.search
);

const isRegister =
    params.get('page') === 'register';

createRoot(
    document.getElementById('root')
).render(
    isRegister
        ? <Register {...config} />
        : <Login {...config} />
);
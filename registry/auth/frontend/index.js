export { default as Login }
    from './components/Login.jsx';

export { default as Register }
    from './components/Register.jsx';

export { default as RememberMeField }
    from './components/RememberMeField.jsx';

export {
    default as ProtectedRoute,
    PermissionGate
} from './components/ProtectedRoute.jsx';

export { useAuth }
    from './hooks/useAuth.js';

export {
    createAuthApi,
    getAuthErrorMessage
} from './services/auth-api.js';

export {
    defaultAuthConfig,
    resolveAuthConfig,
    authThemeToCssVariables
} from './config/auth.config.js';

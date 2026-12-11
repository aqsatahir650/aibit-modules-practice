export { default as Login }
    from './components/Login.jsx';

export { default as Register }
    from './components/Register.jsx';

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
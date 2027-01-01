'use strict';

const fs = require('node:fs');
const path = require('node:path');

function writeFile(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function applyViteUniversalBookingIntegration(frontendDir, options = {}, { apply = false } = {}) {
    const language = options.language === 'typescript' ? 'tsx' : 'jsx';
    const providerName = 'UniversalBookingApp';
    const providerFile = path.join(
        frontendDir,
        'src',
        `${providerName}.${language}`
    );
    const apiUrl = options.backendUrl || '';
    const includeAdmin = options.features?.['booking-admin'] !== false;
    const includeStaff = options.features?.['staff-portal'] === true;

    const source = `import { useMemo, useState } from 'react';
import {
  BookingProvider,
  BookingWizard,
  CustomerBookingsPortal,
  RouterAdapterProvider,
  createViteRouterAdapter,
  createBookingAuthAdapter,
  resolveBookingEnv${includeAdmin ? ',\n  AdminPanel' : ''}${includeStaff ? ',\n  StaffPortal' : ''}
} from './modules/universal-booking';

export default function ${providerName}() {
  const [path, setPath] = useState(window.location.pathname);
  const env = resolveBookingEnv({ apiBaseUrl: ${JSON.stringify(apiUrl)} || undefined });
  const router = useMemo(() => createViteRouterAdapter({
    onNavigate: (href) => {
      window.history.pushState({}, '', href);
      setPath(href);
    },
    currentPath: path
  }), [path]);
  const authAdapter = createBookingAuthAdapter({
    getCurrentUser: () => window.__AIBIT_USER__ || null,
    getHeaders: () => window.__AIBIT_AUTH_HEADERS__ || {}
  });

  let screen = <BookingWizard />;
  if (path.startsWith('/bookings')) screen = <CustomerBookingsPortal />;
  ${includeAdmin ? "if (path.startsWith('/admin')) screen = <AdminPanel />;" : ''}
  ${includeStaff ? "if (path.startsWith('/staff')) screen = <StaffPortal />;" : ''}

  return (
    <RouterAdapterProvider adapter={router}>
      <BookingProvider apiBaseUrl={env.apiBaseUrl} authAdapter={authAdapter}>
        {screen}
      </BookingProvider>
    </RouterAdapterProvider>
  );
}
`;

    const changes = [];
    if (apply) {
        writeFile(providerFile, source);
        changes.push(providerFile);

        const appCandidates = ['src/App.jsx', 'src/App.tsx', 'src/App.js'];
        const appFile = appCandidates
            .map(name => path.join(frontendDir, name))
            .find(file => fs.existsSync(file));
        if (appFile) {
            const current = fs.readFileSync(appFile, 'utf8');
            if (!current.includes(providerName)) {
                const next =
                    `import ${providerName} from './${providerName}';\n` +
                    current.replace(
                        /export default function App\([^)]*\)\s*\{/,
                        match => `${match}\n  if (typeof window !== 'undefined' && ['/book', '/bookings', '/admin', '/staff'].some(prefix => window.location.pathname === prefix || window.location.pathname.startsWith(prefix + '/'))) {\n    return <${providerName} />;\n  }\n`
                    );
                fs.writeFileSync(appFile, next);
                changes.push(appFile);
            }
        }
    }

    return {
        applied: apply,
        complete: true,
        files: [providerFile],
        changes
    };
}

module.exports = {
    applyViteUniversalBookingIntegration
};

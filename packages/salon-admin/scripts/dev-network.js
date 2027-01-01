const { execSync } = require('child_process');
const os = require('os');

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  
  // Look for IPv4 addresses that are not internal (not 127.0.0.1)
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      // Skip internal (loopback) and non-IPv4 addresses
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  
  // Fallback: try to get IP using ipconfig (Windows) or hostname (Linux/Mac)
  try {
    if (process.platform === 'win32') {
      const output = execSync('ipconfig', { encoding: 'utf-8' });
      const match = output.match(/IPv4 Address[.\s]+:\s*(\d+\.\d+\.\d+\.\d+)/);
      if (match && match[1]) {
        return match[1];
      }
    } else {
      const output = execSync('hostname -I', { encoding: 'utf-8' });
      const ips = output.trim().split(/\s+/);
      if (ips.length > 0) {
        return ips[0];
      }
    }
  } catch (error) {
    // Ignore errors
  }
  
  return '0.0.0.0';
}

const localIP = getLocalIP();

console.log('\n🌐 Detected local IP address:', localIP);
console.log('📱 Access from mobile: http://' + localIP + ':3001\n');

// Start Next.js with the detected IP
const { spawn } = require('child_process');
const nextProcess = spawn('npx', ['next', 'dev', '-H', localIP, '-p', '3001'], {
  stdio: 'inherit',
  shell: true
});

nextProcess.on('close', (code) => {
  process.exit(code);
});



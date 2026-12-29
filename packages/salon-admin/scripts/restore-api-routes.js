const fs = require('fs');
const path = require('path');

const apiDir = path.join(process.cwd(), 'app', 'api');
const apiBackupDir = path.join(process.cwd(), '.api-backup');

// Restore API routes if backup exists
if (fs.existsSync(apiBackupDir)) {
  console.log('🔄 Restoring API routes...');
  
  // Remove current API dir if it exists
  if (fs.existsSync(apiDir)) {
    fs.rmSync(apiDir, { recursive: true, force: true });
  }
  
  // Restore from backup
  fs.renameSync(apiBackupDir, apiDir);
  console.log('✅ API routes restored');
}


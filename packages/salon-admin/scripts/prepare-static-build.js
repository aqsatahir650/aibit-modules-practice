const fs = require('fs');
const path = require('path');

// Find all API route files
function findApiRoutes(dir, fileList = []) {
  const files = fs.readdirSync(dir);
  
  files.forEach(file => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    
    if (stat.isDirectory()) {
      findApiRoutes(filePath, fileList);
    } else if (file === 'route.ts' || file === 'route.js') {
      fileList.push(filePath);
    }
  });
  
  return fileList;
}

const apiDir = path.join(process.cwd(), 'app', 'api');
const apiBackupInApp = path.join(process.cwd(), 'app', 'api.backup');
const backupDir = path.join(process.cwd(), '.api-backup');

// Check if we're doing static export
const isStaticExport = process.env.NODE_ENV === 'production' && process.env.ENABLE_STATIC_EXPORT === 'true';

// Clean up any leftover api.backup directories in app folder
if (fs.existsSync(apiBackupInApp)) {
  console.log('🧹 Cleaning up old api.backup directory...');
  fs.rmSync(apiBackupInApp, { recursive: true, force: true });
}

if (isStaticExport && fs.existsSync(apiDir)) {
  console.log('📦 Preparing for static export: removing dynamic exports from API routes...');
  
  // Create backup directory
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  
  // Find all route files
  const routeFiles = findApiRoutes(apiDir);
  
  routeFiles.forEach(routeFile => {
    let content = fs.readFileSync(routeFile, 'utf8');
    
    // Backup original content
    const relativePath = path.relative(apiDir, routeFile);
    const backupFile = path.join(backupDir, relativePath + '.backup');
    const backupFileDir = path.dirname(backupFile);
    if (!fs.existsSync(backupFileDir)) {
      fs.mkdirSync(backupFileDir, { recursive: true });
    }
    fs.writeFileSync(backupFile, content);
    
    // Remove export const dynamic lines
    content = content.replace(/export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"];?\s*\n?/g, '');
    
    fs.writeFileSync(routeFile, content);
    console.log(`✅ Processed: ${relativePath}`);
  });
  
  console.log('✅ API routes prepared for static export');
} else if (!isStaticExport && fs.existsSync(backupDir)) {
  console.log('🔄 Restoring API routes...');
  
  // Restore all backed up files
  function restoreBackups(dir) {
    const files = fs.readdirSync(dir);
    
    files.forEach(file => {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);
      
      if (stat.isDirectory()) {
        restoreBackups(filePath);
      } else if (file.endsWith('.backup')) {
        const originalPath = filePath.replace(backupDir, apiDir).replace('.backup', '');
        const originalDir = path.dirname(originalPath);
        
        if (!fs.existsSync(originalDir)) {
          fs.mkdirSync(originalDir, { recursive: true });
        }
        
        const content = fs.readFileSync(filePath, 'utf8');
        fs.writeFileSync(originalPath, content);
        console.log(`✅ Restored: ${path.relative(apiDir, originalPath)}`);
      }
    });
  }
  
  restoreBackups(backupDir);
  
  // Clean up backup directory
  fs.rmSync(backupDir, { recursive: true, force: true });
  console.log('✅ API routes restored');
}

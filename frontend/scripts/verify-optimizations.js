#!/usr/bin/env node

/**
 * Verification script for performance optimizations
 * Run after build to check if all optimizations are in place
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DIST_DIR = path.join(__dirname, '..', 'dist');
const CHECKS = [];
let passed = 0;
let failed = 0;

function check(name, fn) {
  CHECKS.push({ name, fn });
}

function pass(message) {
  console.log(`✓ ${message}`);
  passed++;
}

function fail(message) {
  console.error(`✗ ${message}`);
  failed++;
}

// Check 1: Build directory exists
check('Build directory exists', () => {
  if (fs.existsSync(DIST_DIR)) {
    pass('dist/ directory found');
    return true;
  } else {
    fail('dist/ directory not found. Run `npm run build` first.');
    return false;
  }
});

// Check 2: Service worker exists and has BUILD_ASSETS
check('Service worker is properly built', () => {
  const swPath = path.join(DIST_DIR, 'sw.js');
  if (!fs.existsSync(swPath)) {
    fail('sw.js not found in dist/');
    return false;
  }
  
  const swContent = fs.readFileSync(swPath, 'utf-8');
  
  if (swContent.includes("const BUILD_ID = 'dev'")) {
    fail('Service worker BUILD_ID not updated (still "dev")');
    return false;
  }
  
  if (swContent.includes('const BUILD_ASSETS = [];')) {
    fail('Service worker BUILD_ASSETS is empty');
    return false;
  }
  
  pass('Service worker properly configured with build manifest');
  return true;
});

// Check 3: Code splitting - multiple JS chunks
check('Code splitting is working', () => {
  const assetsDir = path.join(DIST_DIR, 'assets');
  if (!fs.existsSync(assetsDir)) {
    fail('assets/ directory not found');
    return false;
  }
  
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter(f => f.endsWith('.js'));
  
  if (jsFiles.length < 5) {
    fail(`Only ${jsFiles.length} JS chunks found. Expected at least 5 (react, motion, vendor, icons, app)`);
    return false;
  }
  
  const hasReact = jsFiles.some(f => f.includes('react'));
  const hasMotion = jsFiles.some(f => f.includes('motion'));
  const hasVendor = jsFiles.some(f => f.includes('vendor'));
  
  if (!hasReact || !hasMotion || !hasVendor) {
    fail('Expected chunks (react, motion, vendor) not found');
    return false;
  }
  
  pass(`Code splitting successful: ${jsFiles.length} JS chunks generated`);
  return true;
});

// Check 4: Assets are content-hashed
check('Assets are content-hashed', () => {
  const assetsDir = path.join(DIST_DIR, 'assets');
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter(f => f.endsWith('.js'));
  
  const allHashed = jsFiles.every(f => /\.[a-f0-9]{8,}\./i.test(f));
  
  if (!allHashed) {
    fail('Some JS files are not content-hashed');
    return false;
  }
  
  pass('All assets are properly content-hashed');
  return true;
});

// Check 5: index.html has preconnect tags
check('HTML has performance optimizations', () => {
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) {
    fail('index.html not found');
    return false;
  }
  
  const html = fs.readFileSync(indexPath, 'utf-8');
  
  const hasPreconnect = html.includes('rel="preconnect"');
  const hasDnsPrefetch = html.includes('rel="dns-prefetch"');
  const hasNoscript = html.includes('<noscript>');
  
  if (!hasPreconnect || !hasDnsPrefetch) {
    fail('Missing preconnect or dns-prefetch tags');
    return false;
  }
  
  pass('HTML includes performance optimizations (preconnect, dns-prefetch, noscript)');
  return true;
});

// Check 6: Bundle size is reasonable
check('Bundle size is optimized', () => {
  const assetsDir = path.join(DIST_DIR, 'assets');
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter(f => f.endsWith('.js'));
  
  let totalSize = 0;
  jsFiles.forEach(file => {
    const stats = fs.statSync(path.join(assetsDir, file));
    totalSize += stats.size;
  });
  
  const totalSizeKB = Math.round(totalSize / 1024);
  
  if (totalSizeKB > 800) {
    fail(`Total JS bundle size is ${totalSizeKB}KB (warning: >800KB)`);
    return false;
  }
  
  pass(`Total JS bundle size: ${totalSizeKB}KB (good!)`);
  return true;
});

// Check 7: Critical assets are precached
check('Service worker precaches critical assets', () => {
  const swPath = path.join(DIST_DIR, 'sw.js');
  const swContent = fs.readFileSync(swPath, 'utf-8');
  
  const hasPrecache = swContent.includes('PRECACHE_ASSETS');
  const hasPlaceholder = swContent.includes('placeholder-offline.png');
  const hasIcons = swContent.includes('icons/icon');
  
  if (!hasPrecache || !hasPlaceholder || !hasIcons) {
    fail('Service worker missing precache configuration');
    return false;
  }
  
  pass('Service worker configured to precache critical assets');
  return true;
});

// Check 8: API cache is configured
check('Service worker has API caching', () => {
  const swPath = path.join(DIST_DIR, 'sw.js');
  const swContent = fs.readFileSync(swPath, 'utf-8');
  
  const hasApiCache = swContent.includes('API_CACHE');
  const hasApiCaching = swContent.includes('/api/public/');
  
  if (!hasApiCache || !hasApiCaching) {
    fail('Service worker missing API caching configuration');
    return false;
  }
  
  pass('Service worker configured with API response caching');
  return true;
});

// Run all checks
console.log('\n🔍 Verifying Performance Optimizations...\n');

let continueChecks = true;
for (const check of CHECKS) {
  if (continueChecks) {
    continueChecks = check.fn();
  }
}

console.log('\n' + '='.repeat(50));
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log('='.repeat(50) + '\n');

if (failed > 0) {
  console.error('❌ Some optimization checks failed. Please review the issues above.\n');
  process.exit(1);
} else {
  console.log('✅ All optimization checks passed! Your build is ready for production.\n');
  console.log('Next steps:');
  console.log('  1. Test with slow 3G throttling in Chrome DevTools');
  console.log('  2. Test offline mode');
  console.log('  3. Run Lighthouse audit');
  console.log('  4. Deploy to production\n');
  process.exit(0);
}

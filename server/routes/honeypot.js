const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

// Path to cowrie JSON log file
const LOG_FILE_PATH = path.join(__dirname, '../../cowrie/var/log/cowrie/cowrie.json');

// In-memory store for blocked IPs
let blockedIPs = new Set();

// Classify attack type based on cowrie event and content
function classifyAttack(logEntry) {
  const eventid = logEntry.eventid || '';
  const input = (logEntry.input || '').toLowerCase();
  const username = logEntry.username || '';
  const password = logEntry.password || '';

  // Brute Force Detection
  if (eventid === 'cowrie.login.failed') {
    return { type: 'Brute Force', severity: 'high', icon: '🔐' };
  }
  if (eventid === 'cowrie.login.success') {
    return { type: 'Credential Compromise', severity: 'critical', icon: '🚨' };
  }

  // Command Injection / Execution
  if (eventid === 'cowrie.command.input') {
    // Malware download detection
    if (input.includes('wget') || input.includes('curl') || input.includes('tftp') || input.includes('scp')) {
      return { type: 'Malware Download', severity: 'critical', icon: '💀' };
    }
    // Privilege Escalation
    if (input.includes('sudo') || input.includes('chmod 777') || input.includes('chmod +s') || input.includes('/etc/shadow')) {
      return { type: 'Privilege Escalation', severity: 'critical', icon: '⚡' };
    }
    // Reconnaissance
    if (input.includes('uname') || input.includes('whoami') || input.includes('cat /etc/passwd') || input.includes('ifconfig') || input.includes('id') || input.includes('hostname') || input.includes('netstat') || input.includes('ps aux') || input.includes('cat /etc/os-release')) {
      return { type: 'Reconnaissance', severity: 'medium', icon: '🔍' };
    }
    // Data Exfiltration
    if (input.includes('cat ') || input.includes('head ') || input.includes('tail ') || input.includes('less ') || input.includes('more ')) {
      return { type: 'Data Exfiltration', severity: 'high', icon: '📤' };
    }
    // Persistence
    if (input.includes('crontab') || input.includes('.bashrc') || input.includes('authorized_keys') || input.includes('useradd') || input.includes('adduser')) {
      return { type: 'Persistence', severity: 'critical', icon: '🪝' };
    }
    // Lateral Movement
    if (input.includes('ssh ') || input.includes('nmap') || input.includes('ping ')) {
      return { type: 'Lateral Movement', severity: 'high', icon: '🕸️' };
    }
    // File System Manipulation
    if (input.includes('rm ') || input.includes('mv ') || input.includes('cp ') || input.includes('mkdir')) {
      return { type: 'File Manipulation', severity: 'medium', icon: '📁' };
    }
    // General Command Execution
    return { type: 'Command Execution', severity: 'medium', icon: '⌨️' };
  }

  // Session events
  if (eventid === 'cowrie.session.connect') {
    return { type: 'Connection Attempt', severity: 'low', icon: '🔌' };
  }
  if (eventid === 'cowrie.session.closed') {
    return { type: 'Session Closed', severity: 'info', icon: '🔒' };
  }
  if (eventid === 'cowrie.client.version') {
    return { type: 'Fingerprinting', severity: 'low', icon: '🖐️' };
  }
  if (eventid === 'cowrie.client.kex') {
    return { type: 'Key Exchange', severity: 'info', icon: '🔑' };
  }
  if (eventid === 'cowrie.command.failed') {
    return { type: 'Failed Command', severity: 'low', icon: '❌' };
  }
  if (eventid === 'cowrie.session.file_download') {
    return { type: 'Malware Download', severity: 'critical', icon: '💀' };
  }

  return { type: 'Unknown', severity: 'info', icon: '❓' };
}

module.exports = (io) => {
  // Watch cowrie.json for real-time attack notifications
  let lastSize = 0;
  if (fs.existsSync(LOG_FILE_PATH)) {
    lastSize = fs.statSync(LOG_FILE_PATH).size;
    
    // Watch for changes every 2 seconds
    fs.watchFile(LOG_FILE_PATH, { interval: 2000 }, (curr, prev) => {
      if (curr.size > prev.size) {
        const stream = fs.createReadStream(LOG_FILE_PATH, {
          start: prev.size,
          end: curr.size
        });
        
        let data = '';
        stream.on('data', chunk => { data += chunk; });
        stream.on('end', () => {
          const lines = data.split('\n').filter(l => l.trim());
          lines.forEach(line => {
            try {
              const logEntry = JSON.parse(line);
              const classification = classifyAttack(logEntry);
              
              // Only notify about significant events (skip noise like key exchange)
              const noisyEvents = ['cowrie.client.kex', 'cowrie.client.version'];
              if (!noisyEvents.includes(logEntry.eventid)) {
                // To Admin: Detailed notice
                if (io && io.sendSystemNotice) {
                  io.sendSystemNotice({
                    type: 'attack',
                    title: `Attack: ${classification.type}`,
                    message: `${logEntry.src_ip} -> ${classification.type}`,
                    severity: classification.severity
                  });
                }
                // To Everyone: General alert
                if (io && io.broadcastSystemNotice) {
                  io.broadcastSystemNotice({
                    type: 'attack',
                    title: `Security Alert`,
                    message: `Unauthorized ${classification.type} detected from ${logEntry.src_ip}`,
                    severity: classification.severity
                  });
                }
              }

            } catch (e) {}
          });
        });
      }
    });
  }

  // GET /api/attacks - returns all parsed attack data with classification
  router.get('/attacks', (req, res) => {
    // ... (existing logic)
    try {
      if (!fs.existsSync(LOG_FILE_PATH)) {
        return res.json({ attacks: [], sessions: {}, stats: {} });
      }

      const fileContent = fs.readFileSync(LOG_FILE_PATH, 'utf-8');
      const lines = fileContent.split('\n');
      let attacks = [];
      let sessions = {};       // Track sessions by session ID
      let ipActivity = {};     // Aggregate by IP
      let attackTypeCounts = {};

      lines.forEach(line => {
        if (line.trim()) {
          try {
            const logEntry = JSON.parse(line);
            const classification = classifyAttack(logEntry);
            const ip = logEntry.src_ip || logEntry.peerIP || 'Unknown';
            const sessionId = logEntry.session || 'unknown';
            const time = logEntry.timestamp || new Date().toISOString();
            const isBlocked = blockedIPs.has(ip);

            // Build attack record
            let description = '';
            if (logEntry.eventid === 'cowrie.command.input') {
              description = logEntry.input || 'N/A';
            } else if (logEntry.eventid === 'cowrie.login.failed') {
              description = `Failed Login → ${logEntry.username} / ${logEntry.password}`;
            } else if (logEntry.eventid === 'cowrie.login.success') {
              description = `Successful Login → ${logEntry.username} / ${logEntry.password}`;
            } else if (logEntry.eventid === 'cowrie.session.connect') {
              description = `New SSH connection from port ${logEntry.src_port || '?'}`;
            } else if (logEntry.eventid === 'cowrie.session.closed') {
              description = `Session ended (duration: ${logEntry.duration || '?'}s)`;
            } else if (logEntry.eventid === 'cowrie.client.version') {
              description = `SSH Client: ${logEntry.version || 'unknown'}`;
            } else if (logEntry.eventid === 'cowrie.client.kex') {
              description = `Key exchange (HASSH: ${(logEntry.hassh || '').substring(0, 12)}...)`;
            } else {
              description = logEntry.message || logEntry.eventid || 'Unknown event';
            }

            // Only push meaningful events (skip kex/version noise for the main feed)
            const skipEvents = ['cowrie.client.kex', 'cowrie.client.version'];
            if (!skipEvents.includes(logEntry.eventid)) {
              attacks.push({
                ip,
                command: description,
                time,
                type: classification.type,
                severity: classification.severity,
                icon: classification.icon,
                session: sessionId,
                eventid: logEntry.eventid,
                blocked: isBlocked
              });
            }

            // Track sessions
            if (!sessions[sessionId]) {
              sessions[sessionId] = {
                ip,
                startTime: time,
                endTime: null,
                commands: [],
                loginAttempts: [],
                status: 'active'
              };
            }
            if (logEntry.eventid === 'cowrie.command.input') {
              sessions[sessionId].commands.push({ cmd: logEntry.input, time });
            }
            if (logEntry.eventid === 'cowrie.login.failed' || logEntry.eventid === 'cowrie.login.success') {
              sessions[sessionId].loginAttempts.push({
                username: logEntry.username,
                password: logEntry.password,
                success: logEntry.eventid === 'cowrie.login.success',
                time
              });
            }
            if (logEntry.eventid === 'cowrie.session.closed') {
              sessions[sessionId].endTime = time;
              sessions[sessionId].status = 'closed';
            }

            // Track IP aggregation
            if (!ipActivity[ip]) {
              ipActivity[ip] = { totalEvents: 0, loginAttempts: 0, commands: 0, sessions: new Set(), blocked: isBlocked };
            }
            ipActivity[ip].totalEvents++;
            if (logEntry.eventid === 'cowrie.login.failed' || logEntry.eventid === 'cowrie.login.success') {
              ipActivity[ip].loginAttempts++;
            }
            if (logEntry.eventid === 'cowrie.command.input') {
              ipActivity[ip].commands++;
            }
            ipActivity[ip].sessions.add(sessionId);

            // Count attack types
            attackTypeCounts[classification.type] = (attackTypeCounts[classification.type] || 0) + 1;

          } catch (parseErr) {
            // Ignore invalid JSON lines
          }
        }
      });

      // Convert Sets to counts for JSON serialization
      const ipSummary = {};
      for (const ip in ipActivity) {
        ipSummary[ip] = {
          ...ipActivity[ip],
          sessions: ipActivity[ip].sessions.size
        };
      }

      // Sort by newest first
      attacks.reverse();

      // Build stats object
      const stats = {
        totalAttacks: attacks.length,
        uniqueIPs: Object.keys(ipActivity).length,
        totalSessions: Object.keys(sessions).length,
        activeSessions: Object.values(sessions).filter(s => s.status === 'active').length,
        blockedIPs: blockedIPs.size,
        attackTypes: attackTypeCounts
      };

      res.json({ attacks, sessions, ipSummary, stats });
    } catch (err) {
      console.error('Error reading honeypot logs:', err.message);
      res.status(500).json({ msg: 'Error retrieving attack data' });
    }
  });

  // POST /api/block-ip - block an attacker IP
  router.post('/block-ip', (req, res) => {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ msg: 'IP address required' });
    blockedIPs.add(ip);
    console.log(`🛑 BLOCKED attacker IP: ${ip}`);
    res.json({ msg: `IP ${ip} has been blocked`, blockedIPs: Array.from(blockedIPs) });
  });

  // POST /api/unblock-ip - unblock an attacker IP
  router.post('/unblock-ip', (req, res) => {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ msg: 'IP address required' });
    blockedIPs.delete(ip);
    console.log(`✅ UNBLOCKED IP: ${ip}`);
    res.json({ msg: `IP ${ip} has been unblocked`, blockedIPs: Array.from(blockedIPs) });
  });

  // GET /api/blocked-ips - get list of blocked IPs
  router.get('/blocked-ips', (req, res) => {
    res.json({ blockedIPs: Array.from(blockedIPs) });
  });

  // ─── PORT MONITOR ────────────────────────────────────────────────────────────
  const { execSync } = require('child_process');

  // In-memory store for manually closed ports
  let closedPorts = new Set();

  // Well-known ports map
  const portNames = {
    21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS',
    80: 'HTTP', 110: 'POP3', 143: 'IMAP', 443: 'HTTPS', 445: 'SMB',
    2222: 'Cowrie SSH (Honeypot)', 3000: 'Web App (Node.js)',
    3306: 'MySQL', 5432: 'PostgreSQL', 6379: 'Redis',
    8080: 'HTTP Alt', 8443: 'HTTPS Alt', 27017: 'MongoDB'
  };

  // GET /api/ports - scan open ports on this machine
  router.get('/ports', (req, res) => {
    try {
      // Use ss command to get listening ports (fast, no nmap needed)
      let openPorts = [];
      try {
        const output = execSync("ss -tlnp 2>/dev/null | awk 'NR>1 {print $4}' | grep -oP '(?<=:)\\d+' | sort -n | uniq", { timeout: 5000 }).toString();
        const portList = output.trim().split('\n').filter(Boolean).map(Number).filter(p => p > 0);
        openPorts = portList.map(port => ({
          port,
          name: portNames[port] || 'Unknown Service',
          status: closedPorts.has(port) ? 'blocked' : 'open',
          risk: getRisk(port)
        }));
      } catch (e) {
        // Fallback: return known ports
        openPorts = Object.entries(portNames).map(([port, name]) => ({
          port: parseInt(port),
          name,
          status: closedPorts.has(parseInt(port)) ? 'blocked' : 'open',
          risk: getRisk(parseInt(port))
        }));
      }

      res.json({ ports: openPorts, closedPorts: Array.from(closedPorts) });
    } catch (err) {
      res.status(500).json({ msg: 'Error scanning ports', error: err.message });
    }
  });

  function getRisk(port) {
    if ([21, 23, 445, 3306, 5432, 6379, 27017].includes(port)) return 'critical';
    if ([22, 25, 110, 143].includes(port)) return 'high';
    if ([80, 8080, 2222].includes(port)) return 'medium';
    if ([443, 3000, 8443].includes(port)) return 'low';
    return 'info';
  }

  // POST /api/port-action - open or close a port (admin control)
  router.post('/port-action', (req, res) => {

    const { port, action } = req.body;
    if (!port || !action) return res.status(400).json({ msg: 'Port and action required' });

    const portNum = parseInt(port);
    if (action === 'close') {
      closedPorts.add(portNum);
      console.log(`🔒 Admin CLOSED port: ${portNum}`);
      res.json({ msg: `Port ${portNum} has been closed/blocked`, port: portNum, status: 'blocked' });
    } else if (action === 'open') {
      closedPorts.delete(portNum);
      console.log(`🔓 Admin OPENED port: ${portNum}`);
      res.json({ msg: `Port ${portNum} has been opened`, port: portNum, status: 'open' });
    } else {
      res.status(400).json({ msg: 'Action must be open or close' });
    }
  });

  // ── MASTER RESET ──
  router.post('/reset-all', (req, res) => {
    try {
      // 1. Clear Cowrie logs
      if (fs.existsSync(LOG_FILE_PATH)) {
        fs.writeFileSync(LOG_FILE_PATH, ''); // Empty the file
      }
      
      // 2. Reset in-memory security states
      blockedIPs.clear();
      closedPorts.clear();
      
      console.log('🚨 SYSTEM RESET: All logs and security states cleared by admin');
      res.json({ msg: 'System logs and state have been cleared successfully' });
    } catch (err) {
      res.status(500).json({ msg: 'Reset failed', error: err.message });
    }
  });

  return router;
};



const express = require('express');
const router = express.Router();
const { exec } = require('child_process');
const path = require('path');

// Ports we track for this project
const TRACKED_PORTS = [
  { port: 3000, name: 'Web Server (Node.js)', service: 'node', icon: '🌐', stoppable: false },
  { port: 2222, name: 'SSH Honeypot (Cowrie)', service: 'cowrie', icon: '🍯', stoppable: true },
  { port: 22,   name: 'SSH (System)',          service: 'sshd',  icon: '🔒', stoppable: false },
  { port: 27017, name: 'MongoDB',              service: 'mongod', icon: '🗄️', stoppable: false },
  { port: 80,   name: 'HTTP',                  service: 'http',  icon: '📡', stoppable: false },
  { port: 443,  name: 'HTTPS',                 service: 'https', icon: '🔐', stoppable: false },
];

const COWRIE_DIR = path.join(__dirname, '../../cowrie');

// Check which ports are actually open using ss
function getOpenPorts() {
  return new Promise((resolve) => {
    exec('ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null', (err, stdout) => {
      const openPorts = new Set();
      if (!err && stdout) {
        const lines = stdout.split('\n');
        lines.forEach(line => {
          // Match port numbers from ss output like ":3000" or "0.0.0.0:3000"
          const match = line.match(/:(\d+)\s/);
          if (match) openPorts.add(parseInt(match[1]));
        });
      }
      resolve(openPorts);
    });
  });
}

// Read cowrie JSON log to count attacks per port
function getAttacksPerPort() {
  const fs = require('fs');
  const JSON_LOG = path.join(COWRIE_DIR, 'var/log/cowrie/cowrie.json');
  const portCounts = {};

  try {
    if (!fs.existsSync(JSON_LOG)) return portCounts;
    const lines = fs.readFileSync(JSON_LOG, 'utf-8').split('\n');
    lines.forEach(line => {
      if (!line.trim()) return;
      try {
        const e = JSON.parse(line);
        const dstPort = e.dst_port || 2222;
        portCounts[dstPort] = (portCounts[dstPort] || 0) + 1;
      } catch {}
    });
  } catch {}
  return portCounts;
}

// GET /api/ports - list all tracked ports with status
router.get('/ports', async (req, res) => {
  try {
    const openPorts = await getOpenPorts();
    const attackCounts = getAttacksPerPort();

    const result = TRACKED_PORTS.map(p => ({
      ...p,
      isOpen: openPorts.has(p.port),
      attacks: attackCounts[p.port] || 0
    }));

    res.json({ ports: result });
  } catch (err) {
    res.status(500).json({ msg: 'Error checking ports', error: err.message });
  }
});

// POST /api/port/toggle - start or stop Cowrie honeypot
router.post('/port/toggle', (req, res) => {
  const { port, action } = req.body;

  if (port === 2222 && (action === 'start' || action === 'stop')) {
    const cmd = action === 'start'
      ? `cd ${COWRIE_DIR} && source cowrie-env/bin/activate && cowrie start`
      : `cd ${COWRIE_DIR} && source cowrie-env/bin/activate && cowrie stop`;

    exec(cmd, { shell: '/bin/bash' }, (err, stdout, stderr) => {
      if (err) {
        console.error('Port toggle error:', err.message);
        return res.status(500).json({ msg: `Failed to ${action} service`, error: err.message });
      }
      console.log(`Port ${port} ${action}ed: ${stdout}`);
      res.json({ msg: `Port ${port} (Cowrie) ${action}ed successfully`, output: stdout });
    });
  } else {
    res.status(400).json({ msg: 'Only Cowrie (port 2222) can be toggled via this API' });
  }
});

module.exports = router;

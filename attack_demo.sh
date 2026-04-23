#!/bin/bash
# ================================================
#  REALISTIC MULTI-IP ATTACK DEMO SCRIPT
#  Simulates attacks FROM different IP addresses
#  using real IP aliases on the local machine
# ================================================

echo ""
echo "=============================================="
echo "   🔴 HONEYPOT ATTACK DEMO — MULTI-IP MODE"   
echo "=============================================="
echo ""

HONEYPOT_IP="127.0.0.1"
HONEYPOT_PORT="2222"

# Define attacker IPs and their "profiles"
ATTACKER_IPS=(
    "192.168.10.10"
    "192.168.10.20"
    "10.0.0.50"
    "172.16.0.100"
    "10.10.10.5"
)

ATTACKER_NAMES=(
    "Attacker A (Kali Linux)"
    "Attacker B (Parrot OS)"
    "Attacker C (BlackArch)"
    "Attacker D (Metasploit Framework)"
    "Attacker E (Custom Bot)"
)

# ── STEP 1: Add IP aliases ───────────────────────
echo "  [+] Setting up attacker IP addresses..."
echo ""

for ip in "${ATTACKER_IPS[@]}"; do
    sudo ip addr add "$ip/24" dev lo 2>/dev/null && \
        echo "      ✅ Added IP: $ip" || \
        echo "      ⚠️  $ip already exists"
done

echo ""
sleep 1

# ── STEP 2: SSH login attempts from each IP ──────
echo "  [+] Launching SSH brute-force from each IP..."
echo ""

USERNAMES=("root" "admin" "ubuntu" "pi" "oracle")
PASSWORDS=("password" "admin123" "123456" "qwerty" "letmein")

for i in "${!ATTACKER_IPS[@]}"; do
    SRC_IP="${ATTACKER_IPS[$i]}"
    NAME="${ATTACKER_NAMES[$i]}"
    USER="${USERNAMES[$i]}"
    PASS="${PASSWORDS[$i]}"

    echo "  🌐 $NAME"
    echo "     Source IP : $SRC_IP"
    echo "     Targeting  : $HONEYPOT_IP:$HONEYPOT_PORT"
    echo "     Username   : $USER / $PASS"

    # SSH login attempt (will be logged by Cowrie)
    # -o options to skip key checks, timeout after 5s
    sshpass -p "$PASS" ssh \
        -b "$SRC_IP" \
        -p "$HONEYPOT_PORT" \
        -o StrictHostKeyChecking=no \
        -o UserKnownHostsFile=/dev/null \
        -o ConnectTimeout=5 \
        -o BatchMode=yes \
        "$USER@$HONEYPOT_IP" "whoami; uname -a; cat /etc/passwd; exit" \
        2>/dev/null
    
    echo "     ✅ Attack logged!"
    echo ""
    sleep 1
done

# ── STEP 3: Hydra brute force from first IP ──────
echo "  [+] Running Hydra brute-force from 192.168.10.10..."
echo ""

hydra \
    -l root \
    -P passwords.txt \
    -t 4 \
    -I \
    ssh://$HONEYPOT_IP:$HONEYPOT_PORT \
    2>/dev/null | grep -E "host:|login:|failed"

echo ""
echo "=============================================="
echo "  ✅ ALL ATTACKS COMPLETE!"
echo "  👉 Refresh: http://localhost:3000/admin.html"
echo "  You should now see MULTIPLE attacker IPs!"
echo "=============================================="
echo ""

# Reminder to clean up IPs after demo
echo "  💡 To remove the fake IPs after your demo, run:"
echo "     sudo ip addr del 192.168.10.10/24 dev lo"
echo "     sudo ip addr del 192.168.10.20/24 dev lo"
echo "     sudo ip addr del 10.0.0.50/24 dev lo"
echo "     sudo ip addr del 172.16.0.100/24 dev lo"
echo "     sudo ip addr del 10.10.10.5/24 dev lo"
echo ""

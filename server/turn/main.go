// Lucid TURN service. Clients can use UDP or TCP to the gateway. Each
// allocation can exchange UDP only with the core's multiplexed LiveKit socket.
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"github.com/pion/stun/v4"
	"github.com/pion/turn/v5"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const realm = "lucid"

// Every relay port belongs to one member. A call needs a few for each network adapter, and a
// reconnect leaves some behind until they expire.
const (
	maxPorts       = 4096
	maxMemberPorts = 64
)

func mac(key []byte, s string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(s))
	return h.Sum(nil)
}
func password(key []byte, user string) string {
	return base64.StdEncoding.EncodeToString(mac(key, user))
}
func auth(key []byte) turn.AuthHandler {
	return func(r *turn.RequestAttributes) (string, []byte, bool) {
		fields := strings.Split(r.Username, ":")
		expires, err := strconv.ParseInt(fields[0], 10, 64)
		remaining := expires - time.Now().Unix()
		if err != nil || len(fields) != 4 || r.Realm != realm || (remaining < 0 && r.Method == stun.MethodAllocate) || remaining > 3700 {
			return "", nil, false
		}
		return r.Username, turn.GenerateAuthKey(r.Username, realm, password(key, r.Username)), true
	}
}

type mediaSocket struct {
	net.PacketConn
	target *net.UDPAddr
}

func (s mediaSocket) allowed(a net.Addr) bool {
	p, ok := a.(*net.UDPAddr)
	return ok && p.Port == s.target.Port && p.IP.Equal(s.target.IP)
}
func (s mediaSocket) WriteTo(p []byte, a net.Addr) (int, error) {
	if !s.allowed(a) {
		return 0, net.ErrClosed
	}
	return s.PacketConn.WriteTo(p, a)
}
func (s mediaSocket) ReadFrom(p []byte) (int, net.Addr, error) {
	for {
		n, a, err := s.PacketConn.ReadFrom(p)
		if err != nil || s.allowed(a) {
			return n, a, err
		}
	}
}

type generator struct {
	*turn.RelayAddressGeneratorStatic
	target  *net.UDPAddr
	slots   chan struct{}
	mu      sync.Mutex
	members map[string]int
}

// The member ID is the second part of the signed username, see turnAccess in relay.mjs.
func (g *generator) take(user string) (func(), error) {
	fields := strings.Split(user, ":")
	if len(fields) != 4 {
		return nil, errors.New("unknown member")
	}
	member := fields[1]
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.members[member] >= maxMemberPorts {
		return nil, errors.New("member limit reached")
	}
	select {
	case g.slots <- struct{}{}:
	default:
		return nil, errors.New("capacity reached")
	}
	g.members[member]++
	return sync.OnceFunc(func() {
		g.mu.Lock()
		defer g.mu.Unlock()
		<-g.slots
		if g.members[member]--; g.members[member] == 0 {
			delete(g.members, member)
		}
	}), nil
}

type limited struct {
	mediaSocket
	release func()
}

func (l *limited) Close() error { l.release(); return l.PacketConn.Close() }
func (g *generator) AllocatePacketConn(c turn.AllocateListenerConfig) (net.PacketConn, net.Addr, error) {
	if c.RequestedPort != 0 {
		return nil, nil, errors.New("reserved ports disabled")
	}
	release, err := g.take(c.UserID)
	if err != nil {
		return nil, nil, err
	}
	conn, addr, err := g.RelayAddressGeneratorStatic.AllocatePacketConn(c)
	if err != nil {
		release()
		return nil, nil, err
	}
	return &limited{mediaSocket{conn, g.target}, release}, addr, nil
}

// The TCP listener carries TURN frames only. RFC 6062 TCP allocations are disabled.
func (g *generator) AllocateListener(turn.AllocateListenerConfig) (net.Listener, net.Addr, error) {
	return nil, nil, net.ErrClosed
}
func (g *generator) AllocateConn(turn.AllocateConnConfig) (net.Conn, error) {
	return nil, net.ErrClosed
}
func serve(udp net.PacketConn, tcp net.Listener, ip net.IP, dst *net.UDPAddr, key []byte) (*turn.Server, error) {
	allow := func(_ net.Addr, ip net.IP) bool { return ip.Equal(dst.IP) }
	gen := &generator{
		RelayAddressGeneratorStatic: &turn.RelayAddressGeneratorStatic{RelayAddress: ip, Address: "0.0.0.0"},
		target:                      dst,
		slots:                       make(chan struct{}, maxPorts),
		members:                     map[string]int{},
	}
	return turn.NewServer(turn.ServerConfig{
		Realm: realm, AuthHandler: auth(key),
		PacketConnConfigs: []turn.PacketConnConfig{{PacketConn: udp, RelayAddressGenerator: gen, PermissionHandler: allow}},
		ListenerConfigs:   []turn.ListenerConfig{{Listener: tcp, RelayAddressGenerator: gen, PermissionHandler: allow}},
	})
}
func main() {
	ip := net.ParseIP(os.Getenv("TURN_IP")).To4()
	remote := net.ParseIP(os.Getenv("CORE")).To4()
	key, keyErr := hex.DecodeString(os.Getenv("TURN_KEY"))
	port, err := strconv.Atoi(os.Getenv("TURN_PORT"))
	if err != nil || port < 18000 || port >= 30000 || ip == nil || remote == nil || keyErr != nil || len(key) != 32 {
		log.Fatal("invalid configuration")
	}
	addr := ":" + strconv.Itoa(port)
	udp, err := net.ListenPacket("udp4", addr)
	if err != nil {
		log.Fatal(err)
	}
	tcp, err := net.Listen("tcp4", addr)
	if err != nil {
		log.Fatal(err)
	}
	service, err := serve(udp, tcp, ip, &net.UDPAddr{IP: remote, Port: 7882}, key)
	if err != nil {
		log.Fatal(err)
	}
	defer service.Close()
	select {}
}

//go:build !iamrealnoir

package verifier

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math/big"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	SpartanVerifyVersion = "spartan-verify 0.1.0"
	DefaultTimeout       = 30 * time.Second
	keyTimeout           = 2 * time.Minute
)

// Config gives the verifier command and the directory of uncompressed
// verification keys named by their SHA-256 with a .vk suffix.
type Config struct {
	SpartanVerify string
	KeyDir        string
	Timeout       time.Duration
}

type proofEngine struct {
	mu      sync.Mutex
	closed  bool
	workers map[string]*spartanProcess
}

// New returns a verifier using the compiled issuer keys. It checks the
// executable's version and loads each key on first use.
func New(cfg Config) (*Verifier, error) {
	return newVerifier(cfg, productionModuli())
}

func newVerifier(cfg Config, issuers map[string]*big.Int) (*Verifier, error) {
	if cfg.Timeout == 0 {
		cfg.Timeout = DefaultTimeout
	}
	if cfg.Timeout < 0 {
		return nil, errors.New("verification timeout must be positive")
	}
	if dir, err := os.Stat(cfg.KeyDir); err != nil {
		return nil, fmt.Errorf("verification key directory: %w", err)
	} else if !dir.IsDir() {
		return nil, fmt.Errorf("verification key path %q is not a directory", cfg.KeyDir)
	}
	ctx, cancel := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancel()
	version, err := exec.CommandContext(ctx, cfg.SpartanVerify, "--version").Output()
	if err != nil {
		return nil, fmt.Errorf("running spartan-verify --version: %w", err)
	}
	if strings.TrimSpace(string(version)) != SpartanVerifyVersion {
		return nil, fmt.Errorf("expected %s, got %q", SpartanVerifyVersion, version)
	}
	v := &Verifier{cfg: cfg, issuers: issuers}
	v.engine.workers = make(map[string]*spartanProcess)
	return v, nil
}

// Close stops all verifier child processes and releases their loaded keys.
func (v *Verifier) Close() error {
	v.engine.mu.Lock()
	defer v.engine.mu.Unlock()
	v.engine.closed = true
	var err error
	for _, worker := range v.engine.workers {
		worker.in.Close()
		timer := time.AfterFunc(time.Second, func() { worker.cmd.Process.Kill() })
		err = errors.Join(err, worker.cmd.Wait())
		timer.Stop()
	}
	clear(v.engine.workers)
	return err
}

func (v *Verifier) runProof(c Circuit, proof, inputs []byte) error {
	v.engine.mu.Lock()
	defer v.engine.mu.Unlock()
	if v.engine.closed {
		return errors.New("proof verifier is closed")
	}
	if selected, ok := LookupCircuit(c.VKSHA256); !ok || selected != c {
		return reject("unknown circuit %s", c.VKSHA256)
	}
	worker := v.engine.workers[c.VKSHA256]
	if worker == nil {
		var err error
		worker, err = startSpartan(v.cfg, c)
		if err != nil {
			return err
		}
		v.engine.workers[c.VKSHA256] = worker
	}
	frame := make([]byte, 8, 8+len(proof)+len(inputs))
	binary.BigEndian.PutUint32(frame, uint32(len(proof)))
	binary.BigEndian.PutUint32(frame[4:], uint32(len(inputs)/32))
	frame = append(frame, proof...)
	frame = append(frame, inputs...)
	reply, err := worker.exchange(frame, v.cfg.Timeout)
	if err != nil {
		worker.stop()
		delete(v.engine.workers, c.VKSHA256)
		return reject("spartan-verify: %v%s", err, worker.diagnostic())
	}
	switch reply {
	case "valid\n":
		return nil
	case "invalid\n":
		return reject("spartan-verify rejected the proof or its public inputs")
	default:
		worker.stop()
		delete(v.engine.workers, c.VKSHA256)
		return reject("unexpected response from spartan-verify: %q", reply)
	}
}

type spartanProcess struct {
	cmd    *exec.Cmd
	in     io.WriteCloser
	out    *bufio.Reader
	stderr diagnosticBuffer
}

func startSpartan(cfg Config, c Circuit) (*spartanProcess, error) {
	key := filepath.Join(cfg.KeyDir, c.VKSHA256+".vk")
	cmd := exec.Command(cfg.SpartanVerify, key, c.VKSHA256, strconv.Itoa(c.ProofLength), strconv.Itoa(c.PublicInputCount()))
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return nil, err
	}
	worker := &spartanProcess{cmd: cmd, in: in, out: bufio.NewReader(out)}
	cmd.Stderr = &worker.stderr
	cmd.WaitDelay = time.Second
	if err := cmd.Start(); err != nil {
		in.Close()
		out.Close()
		return nil, fmt.Errorf("starting spartan-verify: %w", err)
	}
	reply, err := worker.exchange(nil, keyTimeout)
	if err == nil && reply != "ready\n" {
		err = fmt.Errorf("unexpected response %q", reply)
	}
	if err != nil {
		worker.stop()
		return nil, fmt.Errorf("loading verification key %s: %w%s", key, err, worker.diagnostic())
	}
	return worker, nil
}

// exchange covers both the write and read with the same timeout. On an
// error the caller must stop the process before using another key worker.
func (p *spartanProcess) exchange(frame []byte, timeout time.Duration) (string, error) {
	type response struct {
		line string
		err  error
	}
	done := make(chan response, 1)
	go func() {
		if len(frame) != 0 {
			if _, err := p.in.Write(frame); err != nil {
				done <- response{err: err}
				return
			}
		}
		line, err := p.out.ReadSlice('\n')
		done <- response{string(line), err}
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case result := <-done:
		return result.line, result.err
	case <-timer.C:
		return "", fmt.Errorf("no response within %v", timeout)
	}
}

func (p *spartanProcess) stop() {
	p.cmd.Process.Kill()
	p.cmd.Wait()
}

func (p *spartanProcess) diagnostic() string {
	if msg := strings.TrimSpace(p.stderr.buf.String()); msg != "" {
		return ": " + msg
	}
	return ""
}

type diagnosticBuffer struct{ buf bytes.Buffer }

func (b *diagnosticBuffer) Write(p []byte) (int, error) {
	if room := 4096 - b.buf.Len(); room > 0 {
		b.buf.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

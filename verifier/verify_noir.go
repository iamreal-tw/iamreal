//go:build iamrealnoir

package verifier

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// BBVersion is the version of bb the verifier runs (spec/proof-verification.md).
const BBVersion = "6.0.0"

// CRSFile is the one file of Barretenberg's common reference string that
// `bb verify` reads: the first point of BN254 G1, 64 bytes.
const (
	CRSFile       = "bn254_g1.dat"
	CRSFileSHA256 = "d6ba9329f8932c12192b37849f772104d20048f76434a3290512d9d814e4116f"
)

// DefaultTimeout is how long one `bb verify` may run before it counts as a
// rejection. A proof verifies in well under a second.
const DefaultTimeout = 30 * time.Second

// Config says where bb and the CRS are.
type Config struct {
	BB      string        // path of the bb 6.0.0 executable
	CRSDir  string        // directory holding CRSFile
	Timeout time.Duration // per proof; DefaultTimeout if zero
}

type proofEngine struct{ crs []byte }

func (v *Verifier) Close() error { return nil }

// New returns a verifier using the issuer keys compiled into the program. It
// checks that cfg.BB runs and is version 6.0.0, and that the CRS file has its
// SHA-256.
func New(cfg Config) (*Verifier, error) {
	return newVerifier(cfg, productionModuli())
}

func newVerifier(cfg Config, issuers map[string]*big.Int) (*Verifier, error) {
	if cfg.Timeout == 0 {
		cfg.Timeout = DefaultTimeout
	}
	v := &Verifier{cfg: cfg, issuers: issuers}
	if err := v.checkBB(); err != nil {
		return nil, err
	}
	crs, err := readCRS(cfg.CRSDir)
	if err != nil {
		return nil, err
	}
	v.engine.crs = crs
	return v, nil
}

// checkBB runs `bb --version` once, when the verifier is made. It has
// DefaultTimeout whatever Config.Timeout is: that one is per proof, and a
// short one (a test's) would otherwise also cut off a bb that is slow to
// start on a loaded machine before it said its version (#220).
func (v *Verifier) checkBB() error {
	ctx, cancel := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, v.cfg.BB, "--version").Output()
	if err != nil {
		return fmt.Errorf("running %s --version: %w", v.cfg.BB, err)
	}
	if got := strings.TrimSpace(string(out)); got != BBVersion {
		return fmt.Errorf("bb is version %q, not %s", got, BBVersion)
	}
	return nil
}

// readCRS reads the CRS file and checks its SHA-256.
func readCRS(dir string) ([]byte, error) {
	b, err := os.ReadFile(filepath.Join(dir, CRSFile))
	if err != nil {
		return nil, fmt.Errorf("CRS: %w", err)
	}
	if sum := sha256.Sum256(b); hex.EncodeToString(sum[:]) != CRSFileSHA256 {
		return nil, fmt.Errorf("CRS: %s does not have SHA-256 %s", CRSFile, CRSFileSHA256)
	}
	return b, nil
}

// runBB writes the files bb reads into a fresh directory and runs
// `bb verify -t noir-recursive` on them. The CRS file is the copy checked in
// New, so bb never reads or downloads anything else.
func (v *Verifier) runProof(c Circuit, proof, publicInputs []byte) error {
	dir, err := os.MkdirTemp("", "iamreal-verify-")
	if err != nil {
		return fmt.Errorf("temporary directory: %w", err)
	}
	defer os.RemoveAll(dir)
	crsDir := filepath.Join(dir, "crs")
	if err := os.Mkdir(crsDir, 0o700); err != nil {
		return err
	}
	files := map[string][]byte{
		filepath.Join(dir, "vk"):            noirVerificationKeys[c.VKSHA256],
		filepath.Join(dir, "proof"):         proof,
		filepath.Join(dir, "public_inputs"): publicInputs,
		filepath.Join(crsDir, CRSFile):      v.engine.crs,
	}
	for name, b := range files {
		if err := os.WriteFile(name, b, 0o600); err != nil {
			return err
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), v.cfg.Timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, v.cfg.BB, "verify",
		"-k", filepath.Join(dir, "vk"),
		"-p", filepath.Join(dir, "proof"),
		"-i", filepath.Join(dir, "public_inputs"),
		"-c", crsDir,
		"-t", "noir-recursive")
	cmd.Dir = dir
	var output bytes.Buffer
	cmd.Stdout = &limitedWriter{w: &output, n: 4096}
	cmd.Stderr = cmd.Stdout
	cmd.WaitDelay = time.Second
	err = cmd.Run()
	switch {
	case ctx.Err() != nil:
		return reject("bb verify did not finish within %v", v.cfg.Timeout)
	case err != nil:
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return reject("bb verify failed (%v): %s", exit.ProcessState, lastLine(output.String()))
		}
		return fmt.Errorf("running bb: %w", err)
	}
	return nil
}

func lastLine(s string) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	return lines[len(lines)-1]
}

// limitedWriter keeps the first n bytes and drops the rest.
type limitedWriter struct {
	w *bytes.Buffer
	n int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	if room := l.n - l.w.Len(); room > 0 {
		if len(p) > room {
			l.w.Write(p[:room])
		} else {
			l.w.Write(p)
		}
	}
	return len(p), nil
}

//go:build !iamrealnoir

package main

import (
	"flag"
	"io"
	"time"

	"github.com/iamreal-tw/iamreal/verifier"
)

const verifierUsage = "usage: iamreal-verify -spartan-verify <path> -vk-dir <dir> [flags] [log file | log directory | -]"

type verifierFlags struct {
	command, keys *string
	timeout       *time.Duration
}

func addVerifierFlags(fs *flag.FlagSet) verifierFlags {
	return verifierFlags{
		command: fs.String("spartan-verify", "", "path of the spartan-verify executable (required)"),
		keys:    fs.String("vk-dir", "", "`directory` of uncompressed verification keys named SHA256.vk (required)"),
		timeout: fs.Duration("timeout", verifier.DefaultTimeout, "time allowed to verify each proof after loading the key"),
	}
}

func (f verifierFlags) ready() bool { return *f.command != "" && *f.keys != "" }

func (f verifierFlags) config() verifier.Config {
	return verifier.Config{SpartanVerify: *f.command, KeyDir: *f.keys, Timeout: *f.timeout}
}

// The Noir randomness offsets are specific to the frozen proof format.
func reportProofDiagnostics(io.Writer, []*verifier.Record) {}

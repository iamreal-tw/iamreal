//go:build iamrealnoir

package main

import (
	"flag"
	"time"

	"github.com/iamreal-tw/iamreal/verifier"
)

const verifierUsage = "usage: iamreal-verify -bb <bb> -crs <dir> [flags] [log file | log directory | -]"

type verifierFlags struct {
	bb, crs *string
	timeout *time.Duration
}

func addVerifierFlags(fs *flag.FlagSet) verifierFlags {
	return verifierFlags{
		bb:      fs.String("bb", "", "path of the `bb` 6.0.0 executable (required)"),
		crs:     fs.String("crs", "", "`directory` holding "+verifier.CRSFile+" (required)"),
		timeout: fs.Duration("timeout", verifier.DefaultTimeout, "time allowed for each bb verify"),
	}
}

func (f verifierFlags) ready() bool { return *f.bb != "" && *f.crs != "" }

func (f verifierFlags) config() verifier.Config {
	return verifier.Config{BB: *f.bb, CRSDir: *f.crs, Timeout: *f.timeout}
}

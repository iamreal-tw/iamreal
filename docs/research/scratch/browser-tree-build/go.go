//go:build ignore

package main

import (
	"fmt"
	"os"
	"time"

	"github.com/iamreal-tw/iamreal/crl"
)

func main() {
	raw, err := os.ReadFile(os.Args[1])
	if err != nil || len(raw)%20 != 0 {
		panic("could not read 20-byte keys")
	}
	keys := make([]crl.Key, len(raw)/20)
	for i := range keys {
		for j := range 20 {
			keys[i][j] = raw[20*i+19-j]
		}
	}
	start := time.Now()
	tree, err := crl.NewTree(keys)
	if err != nil {
		panic(err)
	}
	var target crl.Key
	target[19] = 1
	if _, err := tree.ProveAbsent(target); err != nil {
		panic(err)
	}
	fmt.Printf("Go wall=%.6f hashes=%d root=%064x\n", time.Since(start).Seconds(), tree.Hashes(), tree.Root())
}

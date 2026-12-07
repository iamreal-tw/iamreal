package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"time"
)

type offsiteS3 struct{ bucket string }

func (s offsiteS3) aws(operation string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, "aws", append([]string{
		"s3api", operation, "--bucket", s.bucket, "--output", "json", "--no-cli-pager",
	}, args...)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("%s: %v: %s%s", operation, err, out, stderr.Bytes())
	}
	return out, nil
}

func (s offsiteS3) list() (map[string]int64, error) {
	sizes := map[string]int64{}
	for _, prefix := range []string{"proof-log/", "crl/", ownerSettingsPrefix} {
		out, err := s.aws("list-objects-v2", "--prefix", prefix)
		if err != nil {
			return nil, err
		}
		var listing struct {
			Contents []struct {
				Key  string
				Size int64
			}
		}
		if err := json.Unmarshal(out, &listing); err != nil {
			return nil, fmt.Errorf("list %s: %w", prefix, err)
		}
		for _, object := range listing.Contents {
			sizes[object.Key] = object.Size
		}
	}
	return sizes, nil
}

func (s offsiteS3) head(key string) (copyHead, error) {
	out, err := s.aws("head-object", "--key", key, "--checksum-mode", "ENABLED")
	if err != nil {
		return copyHead{}, fmt.Errorf("%s: %w", key, err)
	}
	var head struct {
		ETag           string
		VersionId      string
		Metadata       map[string]string
		ChecksumSHA256 string
		ChecksumType   string
	}
	if err := json.Unmarshal(out, &head); err != nil {
		return copyHead{}, fmt.Errorf("%s metadata: %w", key, err)
	}
	result := copyHead{etag: head.ETag, version: head.VersionId, date: head.Metadata["publication-date"]}
	if head.ChecksumSHA256 != "" && head.ChecksumType != "COMPOSITE" {
		sum, err := base64.StdEncoding.DecodeString(head.ChecksumSHA256)
		if err != nil || len(sum) != sha256.Size {
			return copyHead{}, invalidCopyf("%s: malformed S3 SHA-256 checksum", key)
		}
		result.sum = (*[sha256.Size]byte)(sum)
	}
	return result, nil
}

func (s offsiteS3) put(file stagedCopy) error {
	args := []string{
		"--key", file.key, "--body", file.path, "--storage-class", "GLACIER_IR",
		"--checksum-algorithm", "SHA256", "--checksum-sha256", base64.StdEncoding.EncodeToString(file.sum[:]),
	}
	if file.key == snapshotKey {
		if file.ifMatch == "" {
			args = append(args, "--if-none-match", "*")
		} else {
			args = append(args, "--if-match", file.ifMatch)
		}
	}
	if file.date != "" {
		args = append(args, "--metadata", "publication-date="+file.date)
	}
	if _, err := s.aws("put-object", args...); err != nil {
		return fmt.Errorf("%s: %w", file.key, err)
	}
	return nil
}

func (s offsiteS3) get(key, path string) (string, error) {
	out, err := s.aws("get-object", "--key", key, path)
	if err != nil {
		return "", fmt.Errorf("%s: %w", key, err)
	}
	var object struct{ VersionId string }
	if err := json.Unmarshal(out, &object); err != nil {
		return "", fmt.Errorf("%s metadata: %w", key, err)
	}
	return object.VersionId, nil
}

func (s offsiteS3) getVersion(key, version, path string) error {
	_, err := s.aws("get-object", "--key", key, "--version-id", version, path)
	return err
}

var copyBucketPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$`)

func runOffsiteCopy(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("iamreal-verify offsite-copy", flag.ContinueOnError)
	fs.SetOutput(stderr)
	outside := fs.Bool("allow-outside-workflow", false, "allow an isolated copy outside the serialized workflow")
	data := fs.String("data", "", "public data URL or a local directory")
	commit := fs.String("independent-commit", "", "commit containing the independent fingerprint file")
	independent := fs.String("independent-directory", "", "directory containing independently saved fingerprints.jsonl")
	bucket := fs.String("bucket", "", "S3 bucket")
	kind := fs.String("proof-log", "", "production or test")
	if err := fs.Parse(args); err != nil {
		return exitError
	}
	if fs.NArg() != 0 || !commitPattern.MatchString(*commit) || *independent == "" || *data == "" || !copyBucketPattern.MatchString(*bucket) {
		fmt.Fprintln(stderr, "usage: iamreal-verify offsite-copy -independent-commit <commit> -independent-directory <directory> -data <URL or directory> -bucket <bucket> -proof-log <production or test>")
		return exitError
	}
	if os.Getenv("GITHUB_WORKFLOW") != "offsite-copy" {
		if !*outside {
			return copyStatus(stderr, fmt.Errorf("run the offsite-copy workflow or explicitly pass -allow-outside-workflow"))
		}
		fmt.Fprintln(stderr, "warning: outside the serialized offsite-copy workflow; ensure this is the only writer")
	}
	r, err := copyProofLog(*kind)
	if err != nil {
		return copyStatus(stderr, err)
	}
	src, err := openSource(*data)
	if err != nil {
		return copyStatus(stderr, err)
	}
	return copyOffsite(src, dirSource(*independent), r, offsiteS3{*bucket}, stdout, time.Now(), *commit)
}

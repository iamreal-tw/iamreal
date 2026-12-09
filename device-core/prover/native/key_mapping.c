// The app can compile and call this helper independently of the Rust core.
// Only the public proving key is written to the temporary file.
#define _POSIX_C_SOURCE 200809L
#include "key_mapping.h"

#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include <zlib.h>

static int write_all(int fd, const uint8_t *data, size_t len) {
    while (len != 0) {
        ssize_t written = write(fd, data, len);
        if (written < 0 && errno == EINTR) continue;
        if (written <= 0) return written == 0 ? EIO : errno;
        data += written;
        len -= (size_t)written;
    }
    return 0;
}

static int decompress(int fd, const uint8_t *gzip, size_t gzip_len, size_t expected_len) {
    z_stream stream = {0};
    if (inflateInit2(&stream, MAX_WBITS + 16) != Z_OK) return EIO;
    stream.next_in = (Bytef *)gzip;
    stream.avail_in = (uInt)gzip_len;

    uint8_t block[64 * 1024];
    size_t remaining = expected_len;
    int error;
    int status;
    do {
        stream.next_out = block;
        stream.avail_out = sizeof(block);
        status = inflate(&stream, Z_NO_FLUSH);
        const size_t count = sizeof(block) - stream.avail_out;
        if ((status != Z_OK && status != Z_STREAM_END) || count > remaining) {
            error = EINVAL;
            break;
        }
        remaining -= count;
        error = write_all(fd, block, count);
    } while (error == 0 && status != Z_STREAM_END);
    if (error == 0 && (remaining != 0 || stream.avail_in != 0)) error = EINVAL;
    inflateEnd(&stream);
    return error;
}

int iamreal_key_map(const char *dir, const uint8_t *gzip, size_t gzip_len,
                    size_t expected_len, iamreal_key_mapping *out) {
    if (dir == NULL || dir[0] == '\0' || gzip == NULL || gzip_len > UINT_MAX
        || expected_len == 0 || out == NULL || out->data != NULL || out->len != 0) return EINVAL;

    const char suffix[] = "/iamreal-key-XXXXXX";
    size_t len = strlen(dir);
    if (len > SIZE_MAX - sizeof(suffix)) return EOVERFLOW;
    char *path = malloc(len + sizeof(suffix));
    if (path == NULL) return ENOMEM;
    memcpy(path, dir, len);
    memcpy(path + len, suffix, sizeof(suffix));

    int fd = mkstemp(path);
    int error = fd < 0 ? errno : 0;
    // Unlink before writing any bytes. The mapping and the open descriptor
    // are the only owners, even if the app cancels or the process exits.
    if (error == 0 && unlink(path) != 0) error = errno;
    free(path);
    if (fd < 0) return error;

    if (error == 0) error = decompress(fd, gzip, gzip_len, expected_len);
    if (error == 0) {
        void *mapped = mmap(NULL, expected_len, PROT_READ, MAP_PRIVATE, fd, 0);
        if (mapped == MAP_FAILED) {
            error = errno;
        } else {
            out->data = mapped;
            out->len = expected_len;
        }
    }
    close(fd);
    return error;
}

void iamreal_key_unmap(iamreal_key_mapping *key) {
    if (key == NULL || key->data == NULL) return;
    munmap((void *)key->data, key->len);
    *key = (iamreal_key_mapping){0};
}

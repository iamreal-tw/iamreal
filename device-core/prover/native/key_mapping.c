// The app can compile and call this helper independently of the Rust core.
// Only the public proving key is written to the temporary file.
#define _POSIX_C_SOURCE 200809L
#include "key_mapping.h"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#include <zlib.h>

#define KEY_PREFIX "iamreal-key-"

static int remove_key(int dir, const char *name) {
    for (;;) {
        if (unlinkat(dir, name, 0) == 0 || errno == ENOENT) return 0;
        if (errno != EINTR) return errno;
    }
}

int iamreal_key_cleanup(const char *dir) {
    if (dir == NULL || dir[0] == '\0') return EINVAL;
    DIR *files = opendir(dir);
    if (files == NULL) return errno;
    int directory = dirfd(files);
    int error = 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(files);
        if (entry == NULL) {
            error = errno;
            break;
        }
        const char *name = entry->d_name;
        const size_t prefix_len = sizeof(KEY_PREFIX) - 1;
        if (strncmp(name, KEY_PREFIX, prefix_len) != 0) continue;
        const char *suffix = name + prefix_len;
        if (strlen(suffix) != 6 || strspn(suffix,
            "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz") != 6) continue;
        struct stat info;
        if (fstatat(directory, name, &info, AT_SYMLINK_NOFOLLOW) != 0) {
            if (errno == ENOENT) continue;
            error = errno;
            break;
        }
        if (!S_ISREG(info.st_mode) || info.st_size != 0 || info.st_nlink != 1
            || info.st_uid != geteuid()) continue;
        error = remove_key(directory, name);
        if (error != 0) break;
    }
    if (closedir(files) != 0 && error == 0) error = errno;
    return error;
}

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

    const char suffix[] = "/" KEY_PREFIX "XXXXXX";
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
    if (fd >= 0) {
        error = remove_key(AT_FDCWD, path);
        if (error != 0) {
            close(fd);
            fd = -1;
            // The pathname still exists if the first attempt failed.
            (void)remove_key(AT_FDCWD, path);
        }
    }
    free(path);
    if (fd < 0) return error;

    error = decompress(fd, gzip, gzip_len, expected_len);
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

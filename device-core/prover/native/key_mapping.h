#ifndef IAMREAL_KEY_MAPPING_H
#define IAMREAL_KEY_MAPPING_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* App-side ownership of a read-only mapping. Initialize with {0}. */
typedef struct {
    const uint8_t *data;
    size_t len;
} iamreal_key_mapping;

/* Removes this app's empty leftovers from its private temp directory.
 * Call at startup, before starting any key maps in that directory. */
int iamreal_key_cleanup(const char *dir);

/* Decompresses one gzip member into an anonymous temporary file in dir.
 * The caller supplies the expected uncompressed length. Returns zero on
 * success, an errno value otherwise. out must be empty on entry. */
int iamreal_key_map(const char *dir, const uint8_t *gzip, size_t gzip_len,
                    size_t expected_len, iamreal_key_mapping *out);

/* Releases the mapping after all core calls borrowing it have returned. */
void iamreal_key_unmap(iamreal_key_mapping *key);

#ifdef __cplusplus
}
#endif
#endif

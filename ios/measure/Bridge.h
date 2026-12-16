#include "iamreal_device_core.h"
#include "iamreal_device_core_testing.h"
#include "key_mapping.h"
#include <os/proc.h>

/// This app's current physical footprint in bytes, or zero if unavailable.
uint64_t measurement_footprint(void);

#include <mach/mach.h>
#include <malloc/malloc.h>
#include <stdint.h>
#include <sys/resource.h>
#include <sys/mman.h>

struct sample {
    uint64_t rss, footprint, malloc_in_use;
};

int proof_memory_sample(struct sample *out) {
    task_vm_info_data_t info;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count) != KERN_SUCCESS)
        return -1;
    malloc_statistics_t heap;
    malloc_zone_statistics(NULL, &heap);
    *out = (struct sample){info.resident_size, info.phys_footprint, heap.size_in_use};
    return 0;
}

uint64_t proof_memory_maxrss(void) {
    struct rusage usage;
    return getrusage(RUSAGE_SELF, &usage) == 0 ? (uint64_t)usage.ru_maxrss : 0;
}

void *proof_memory_map(int fd, size_t len) {
    void *mapping = mmap(NULL, len, PROT_READ, MAP_PRIVATE, fd, 0);
    return mapping == MAP_FAILED ? NULL : mapping;
}

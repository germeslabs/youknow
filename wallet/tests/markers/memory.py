"""Looks for byte strings in the writable memory of a process, for linux.ts. Reads JSON from stdin, answers JSON."""

import json
import re
import struct
import sys

PAGE = 4096
IN_USE = 0b11 << 62  # In memory, or moved to the disk.

asked = json.load(sys.stdin)
needles = [bytes.fromhex(needle) for needle in asked["needles"]]
process = f"/proc/{asked['pid']}"


def parts_in_use(start, end, pagemap):
    """Most of what a program reserves was never used, and reading that would take minutes."""
    pagemap.seek(start // PAGE * 8)
    entries = pagemap.read((end - start) // PAGE * 8)
    begin = None
    for index, (entry,) in enumerate(struct.iter_unpack("Q", entries)):
        if entry & IN_USE:
            begin = index if begin is None else begin
        elif begin is not None:
            yield start + begin * PAGE, start + index * PAGE
            begin = None
    if begin is not None:
        yield start + begin * PAGE, end


found = set()
size = 0
with open(f"{process}/maps") as maps, open(f"{process}/mem", "rb", 0) as memory:
    with open(f"{process}/pagemap", "rb", 0) as pagemap:
        for line in maps.readlines():
            start, end, rights = re.match(r"([0-9a-f]+)-([0-9a-f]+) (\S+)", line).groups()
            if not rights.startswith("rw"):
                continue
            for at, last in parts_in_use(int(start, 16), int(end, 16), pagemap):
                try:
                    memory.seek(at)
                    content = memory.read(last - at)
                except OSError:
                    continue  # Given back in the meantime, or a device.
                size += len(content)
                found.update(i for i, needle in enumerate(needles) if i not in found and needle in content)
print(json.dumps({"bytes": size, "found": sorted(found)}))

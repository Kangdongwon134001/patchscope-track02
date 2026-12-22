function cancelBooking(count: number): number { return count; }
function estimateWait(groups: number): number { return groups * 8; }
function priorityCount(total: number, served: number): number { return Math.max(0, total - served); }

/** Whether the strip needs trailing clones for this number of slides. */
export function hasLoopClones(
  childrenLength: number,
  isLooped: boolean | undefined
) {
  return childrenLength > 1 && isLooped;
}

/** Counts the trailing copies, including any needed for in-flight navigation. */
export function getLoopCopyCount(
  childrenLength: number,
  isLooped: boolean | undefined,
  extraCopies: number
) {
  return hasLoopClones(childrenLength, isLooped)
    ? Math.min(2 + extraCopies, childrenLength)
    : 0;
}

/** Finds a page's preferred offset in DIP, using the trailing copy of page zero when looping. */
export function getCriticalOffset(
  page: number,
  width: number,
  childrenLength: number,
  isLooped: boolean | undefined
) {
  let slot = 0;
  if (page === 0 && hasLoopClones(childrenLength, isLooped)) {
    slot = childrenLength;
  } else if (page > 0 && page < childrenLength) {
    slot = page;
  }
  return slot * width;
}

/** Maps loop copies and the step before page zero back to logical indices. */
export function normalizePageNumber(page: number, childrenLength: number) {
  if (childrenLength === 1 || page === childrenLength) {
    return 0;
  } else if (page > childrenLength) {
    return 1;
  } else if (page < 0) {
    return childrenLength - 1;
  }
  return page;
}

function pageAtSlot(slot: number, childrenLength: number, extraCopies: number) {
  return extraCopies && slot > childrenLength + 1
    ? slot % childrenLength
    : normalizePageNumber(slot, childrenLength);
}

/** Resolves the closest logical page after the scroll settles. */
export function calculateCurrentPage(
  offset: number,
  width: number,
  childrenLength: number,
  extraCopies: number
) {
  return pageAtSlot(Math.round(offset / width), childrenLength, extraCopies);
}

/** Predicts the destination from the most recent scroll offset and direction of travel. */
export function calculateNextPage(
  direction: 'left' | 'right',
  offset: number,
  width: number,
  childrenLength: number,
  extraCopies: number
) {
  const ratio = offset / width;
  const page = direction === 'right' ? Math.ceil(ratio) : Math.floor(ratio);
  return pageAtSlot(page, childrenLength, extraCopies);
}

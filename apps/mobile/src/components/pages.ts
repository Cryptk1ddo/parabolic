/** The three main pages, left to right. Home is the middle one; Insights is a swipe right away, Timeline a swipe left. */
export const PAGE = { insights: 0, home: 1, timeline: 2 } as const;

/**
 * Pages that use sideways swipes themselves (the Timeline moves between days). On these the pager
 * listens only on a strip at the edge that faces Home, so a swipe from the very edge still goes back.
 */
export const EDGE_ONLY_PAGES: ReadonlySet<number> = new Set([PAGE.timeline]);

/** Width of that strip, in points. */
export const EDGE_WIDTH = 24;

/** The edge that faces Home: Timeline sits right of Home, so its strip is on the left. */
export const homeEdge = (page: number): 'left' | 'right' => (page > PAGE.home ? 'left' : 'right');

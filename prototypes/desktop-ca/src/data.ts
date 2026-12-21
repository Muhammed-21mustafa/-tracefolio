export const folders = ["Computer Science", "Lecture Notes", "Networking"];
export const docs = [
	{
		name: "Algorithms.pdf",
		folder: folders[0],
		count: 248,
		page: 37,
		chapter: "Searching and sorting",
		number: "3.2",
		title: "Binary search",
		intro:
			"Searching is a fundamental operation in computer science. When the elements of a collection are arranged in sorted order, we can use this structure to search more efficiently.",
		text: "The binary search algorithm compares the target value with the middle element of a sorted array. If they differ, half of the search space can be discarded.",
		after:
			"Each comparison reduces the remaining interval by half. For an array of n elements, the worst-case running time grows logarithmically.",
		before: [
			"Linear search",
			"A sequential scan examines each item until it finds the desired value or reaches the end of the list.",
		],
		next: [
			"Loop invariants",
			"At the start of every iteration, the target, if present, must lie inside the remaining interval.",
		],
	},
	{
		name: "Data Structures.pdf",
		folder: folders[0],
		count: 186,
		page: 21,
		chapter: "Arrays and lists",
		number: "2.4",
		title: "Ordered arrays",
		intro:
			"The layout of a data structure determines the cost of accessing a single element. An array permits direct access by index.",
		text: "Unlike linear search, binary search requires a sorted collection and uses random access to locate the midpoint in constant time.",
		after:
			"A linked list must traverse its nodes in order. Even when its keys are sorted, finding the midpoint can be expensive.",
		before: [
			"Array storage",
			"An array stores values of the same type in a contiguous block of memory.",
		],
		next: [
			"Insertion cost",
			"Inserting an element into a sorted array may require shifting several existing elements.",
		],
	},
	{
		name: "Computer Science Notes.pdf",
		folder: folders[1],
		count: 64,
		page: 14,
		chapter: "Lecture notes",
		number: "4.1",
		title: "Divide and conquer",
		intro:
			"A problem can often be solved by breaking it into smaller instances of the same problem. Consider looking up a number in an ordered list.",
		text: "In each iteration of binary search, we reduce the problem size by a factor of two. This gives a time complexity of O(log n).",
		after:
			"Only one of the two halves needs further examination. Contrast this with merge sort, which recursively processes both halves.",
		before: [
			"Recursive functions",
			"A recursive definition specifies a base case and a way to reduce a larger problem.",
		],
		next: [
			"Merge sort",
			"Two sorted lists can be combined in a single pass by comparing their first elements.",
		],
	},
	{
		name: "Computer Networks.pdf",
		folder: folders[2],
		count: 152,
		page: 48,
		chapter: "Network layer",
		number: "5.1",
		title: "Packet forwarding",
		intro:
			"A router chooses the next hop for a packet using the destination address and a forwarding table.",
		text: "A routing table maps network prefixes to the next hop. When multiple entries match, the router selects the longest matching prefix.",
		after:
			"Forwarding decisions are local to each router and can change as the network topology changes.",
		before: [
			"IP addresses",
			"The network prefix identifies the subnet to which a host belongs.",
		],
		next: [
			"Default routes",
			"A default route provides a path for destinations without a more specific entry.",
		],
	},
];
export type Doc = (typeof docs)[number];
export function content(d: Doc, offset: number) {
	if (!offset) return d;
	const [title, text] = offset < 0 ? d.before : d.next;
	return { title, text, intro: "", after: "" };
}
export function find(d: Doc, q: string) {
	for (const offset of [0, -1, 1]) {
		const { title, intro, text, after } = content(d, offset);
		const excerpt = [text, intro, after, title].find((s) => s.includes(q));
		if (excerpt) return { doc: d, offset, excerpt };
	}
}

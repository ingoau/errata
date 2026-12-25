declare module '*.svelte' {
	const component: { element: CustomElementConstructor };
	export default component;
}

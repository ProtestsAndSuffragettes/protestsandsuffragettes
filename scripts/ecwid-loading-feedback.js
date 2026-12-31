/**
 * Accessible loading feedback for Ecwid product navigation and hydration.
 */
(function () {
	const dynamicStoreSelector = '#dynamic-ec-store-container .ec-store';
	const productReadySelector = `${dynamicStoreSelector} .product-details__product-title`;
	const loadingMarkerAttribute = 'data-pns-ecwid-loading';
	const loadingStageAttribute = 'data-pns-ecwid-loading-stage';
	const loadingStatusClass = 'pns-ecwid-loading-status';
	const productIdPattern = /-p([0-9]+)(?:\/|[?#&]|$)/;
	const loadingIntentTimeout = 1000;
	const loadingSafetyTimeout = 15000;

	let loadingProductId = '';
	let loadingInitialReadyElement = null;
	let loadingInitialTitle = '';
	let loadingTargetName = '';
	let loadingIntentProductId = '';
	let loadingIntentTimer = 0;
	let loadingReadyFrame = 0;
	let loadingSafetyTimer = 0;
	let initialized = false;

	/**
	 * Extract the Ecwid product ID from a storefront URL.
	 *
	 * @param {string} url Candidate product URL.
	 * @return {string} Product ID, or an empty string when absent.
	 */
	function getProductIdFromUrl(url) {
		const productUrl = new URL(url, window.location.href);
		const match =
			`${productUrl.pathname}${productUrl.search}${productUrl.hash}`.match(
				productIdPattern
			);

		return match ? match[1] : '';
	}

	/**
	 * Read the Ecwid product ID for the current page location.
	 *
	 * @return {string} Product ID, or an empty string on non-product routes.
	 */
	function getCurrentProductId() {
		return getProductIdFromUrl(window.location.href);
	}

	/**
	 * Resolve the product card container for a product link wrapper.
	 *
	 * @param {Element} cardWrap Product link or card wrapper element.
	 * @return {Element} Product card element.
	 */
	function getCardElement(cardWrap) {
		return cardWrap.closest('.grid-product') || cardWrap;
	}

	/**
	 * Locate the active Ecwid storefront root element.
	 *
	 * @return {Element|null} Storefront element, if present.
	 */
	function getStoreElement() {
		return document.querySelector('.pns-shop-storefront, .ec-store');
	}

	/**
	 * Find a visible, rendered Ecwid product title element.
	 *
	 * @return {Element|undefined} Visible product title element when hydrated.
	 */
	function getReadyProductTitle() {
		return Array.from(document.querySelectorAll(productReadySelector)).find(
			(element) => {
				if (
					!element.textContent?.trim() ||
					!element.getClientRects().length
				) {
					return false;
				}

				let currentElement = element;

				while (
					currentElement &&
					currentElement !== document.documentElement
				) {
					const style = window.getComputedStyle(currentElement);

					if (
						currentElement.hidden ||
						currentElement.getAttribute('aria-hidden') === 'true' ||
						style.display === 'none' ||
						style.visibility === 'hidden' ||
						style.visibility === 'collapse' ||
						Number.parseFloat(style.opacity) === 0
					) {
						return false;
					}

					currentElement = currentElement.parentElement;
				}

				return true;
			}
		);
	}

	/**
	 * Return or create the shared live-region loading status element.
	 *
	 * @return {HTMLElement} Loading status container.
	 */
	function ensureLoadingStatus() {
		let status = document.querySelector(`.${loadingStatusClass}`);

		if (status) {
			return status;
		}

		status = document.createElement('div');
		status.className = loadingStatusClass;
		status.hidden = true;
		status.setAttribute('role', 'status');
		status.setAttribute('aria-live', 'polite');
		status.setAttribute('aria-atomic', 'true');

		const spinner = document.createElement('span');
		spinner.className = `${loadingStatusClass}__spinner`;
		spinner.setAttribute('aria-hidden', 'true');

		const label = document.createElement('span');
		label.className = `${loadingStatusClass}__label`;

		status.append(spinner, label);
		document.body.append(status);

		return status;
	}

	/**
	 * Clear all active product loading timers, attributes, and status text.
	 */
	function clearProductLoading() {
		window.clearTimeout(loadingIntentTimer);
		window.clearTimeout(loadingSafetyTimer);
		window.cancelAnimationFrame(loadingReadyFrame);
		loadingIntentTimer = 0;
		loadingReadyFrame = 0;
		loadingSafetyTimer = 0;
		loadingProductId = '';
		loadingInitialReadyElement = null;
		loadingInitialTitle = '';
		loadingTargetName = '';
		loadingIntentProductId = '';

		if (document.body) {
			document.body.removeAttribute(loadingStageAttribute);
		}

		document
			.querySelectorAll(`[${loadingMarkerAttribute}]`)
			.forEach((element) => {
				element.removeAttribute(loadingMarkerAttribute);
				element.removeAttribute('aria-busy');
			});

		const status = document.querySelector(`.${loadingStatusClass}`);

		if (status) {
			status.hidden = true;
			const label = status.querySelector(`.${loadingStatusClass}__label`);

			if (label) {
				label.textContent = '';
			}
		}
	}

	/**
	 * Read the visible product title from a product card wrapper.
	 *
	 * @param {Element} cardWrap Product card wrapper element.
	 * @return {string} Trimmed product name, or an empty string.
	 */
	function getProductName(cardWrap) {
		return (
			getCardElement(cardWrap)
				.querySelector('.grid-product__title-inner')
				?.textContent?.trim() || ''
		);
	}

	/**
	 * Synchronise loading stage and busy attributes onto the active storefront.
	 */
	function syncLoadingSurface() {
		if (!loadingProductId) {
			return;
		}

		if (document.body) {
			document.body.setAttribute(
				loadingStageAttribute,
				getCurrentProductId() === loadingProductId
					? 'destination'
					: 'navigation'
			);
		}

		const storeElement = getStoreElement();

		if (storeElement) {
			if (
				storeElement.getAttribute(loadingMarkerAttribute) !==
				loadingProductId
			) {
				storeElement.setAttribute(
					loadingMarkerAttribute,
					loadingProductId
				);
			}

			if (storeElement.getAttribute('aria-busy') !== 'true') {
				storeElement.setAttribute('aria-busy', 'true');
			}
		}
	}

	/**
	 * Poll animation frames until the target product finishes hydrating.
	 */
	function monitorProductReadiness() {
		if (!loadingProductId) {
			return;
		}

		syncLoadingSurface();

		if (!maybeFinishProductLoading()) {
			loadingReadyFrame = window.requestAnimationFrame(
				monitorProductReadiness
			);
		}
	}

	/**
	 * Enter the loading state for a product navigation or hydration.
	 *
	 * @param {string}       productId  Target Ecwid product ID.
	 * @param {Element|null} [cardWrap] Initiating product card wrapper, if any.
	 */
	function startProductLoading(productId, cardWrap) {
		if (!document.body || !productId) {
			return;
		}

		const cardElement = cardWrap ? getCardElement(cardWrap) : null;

		if (loadingProductId === productId) {
			if (cardElement) {
				cardElement.setAttribute(loadingMarkerAttribute, productId);
				cardElement.setAttribute('aria-busy', 'true');
			}

			syncLoadingSurface();
			return;
		}

		clearProductLoading();
		loadingProductId = productId;
		loadingInitialReadyElement = getReadyProductTitle();
		loadingInitialTitle =
			loadingInitialReadyElement?.textContent?.trim() || '';

		const storeElement = getStoreElement();
		const status = ensureLoadingStatus();
		const productName = cardWrap ? getProductName(cardWrap) : '';
		const label = status.querySelector(`.${loadingStatusClass}__label`);
		const loadingMessage = productName
			? `Loading ${productName}\u2026`
			: 'Loading product\u2026';

		loadingTargetName = productName;

		document.body.setAttribute(loadingMarkerAttribute, productId);
		document.body.setAttribute(
			loadingStageAttribute,
			cardWrap ? 'navigation' : 'destination'
		);

		[cardElement, storeElement].filter(Boolean).forEach((element) => {
			element.setAttribute(loadingMarkerAttribute, productId);
			element.setAttribute('aria-busy', 'true');
		});

		if (label) {
			label.textContent = loadingMessage;
		}

		/*
		 * This must be paintable during the initiating pointer/key event. Ecwid can
		 * delay or replace the document before a timer or animation frame runs.
		 */
		status.hidden = false;

		loadingSafetyTimer = window.setTimeout(
			clearProductLoading,
			loadingSafetyTimeout
		);
		loadingReadyFrame = window.requestAnimationFrame(
			monitorProductReadiness
		);
	}

	/**
	 * Start provisional loading feedback on pointer or keyboard intent.
	 *
	 * @param {string}       productId  Target Ecwid product ID.
	 * @param {Element|null} [cardWrap] Initiating product card wrapper, if any.
	 */
	function startProductIntent(productId, cardWrap) {
		startProductLoading(productId, cardWrap);
		loadingIntentProductId = productId;
		window.clearTimeout(loadingIntentTimer);
		loadingIntentTimer = window.setTimeout(() => {
			if (loadingIntentProductId === productId) {
				clearProductLoading();
			}
		}, loadingIntentTimeout);
	}

	/**
	 * Commit loading feedback when a product link click completes.
	 *
	 * @param {string}       productId  Target Ecwid product ID.
	 * @param {Element|null} [cardWrap] Initiating product card wrapper, if any.
	 */
	function commitProductLoading(productId, cardWrap) {
		window.clearTimeout(loadingIntentTimer);
		loadingIntentTimer = 0;
		loadingIntentProductId = '';

		if (loadingProductId !== productId) {
			startProductLoading(productId, cardWrap);
		}
	}

	/**
	 * Clear loading feedback once the destination product title is visible.
	 *
	 * @return {boolean} True when loading finished and was cleared.
	 */
	function maybeFinishProductLoading() {
		const readyElement = getReadyProductTitle();
		const readyTitle = readyElement?.textContent?.trim() || '';
		const routeIsReady =
			getCurrentProductId() === loadingProductId &&
			readyElement &&
			(!loadingInitialReadyElement ||
				readyElement !== loadingInitialReadyElement ||
				readyTitle !== loadingInitialTitle ||
				(loadingTargetName && readyTitle === loadingTargetName));

		if (loadingProductId && routeIsReady) {
			clearProductLoading();
			return true;
		}

		return false;
	}

	/**
	 * Start loading feedback when landing directly on an unhydrated product route.
	 */
	function startCurrentProductLoading() {
		const productId = getCurrentProductId();

		if (productId && !getReadyProductTitle()) {
			startProductLoading(productId);
		}
	}

	/**
	 * Determine whether a user interaction on a product link should trigger feedback.
	 *
	 * @param {MouseEvent|KeyboardEvent} event     Originating DOM event.
	 * @param {HTMLAnchorElement}        link      Activated anchor element.
	 * @param {string}                   productId Extracted Ecwid product ID.
	 * @return {boolean} True when the link navigates in-page to another product.
	 */
	function shouldHandleProductLink(event, link, productId) {
		if (
			(event.button !== undefined && event.button !== 0) ||
			event.metaKey ||
			event.altKey ||
			event.ctrlKey ||
			event.shiftKey ||
			!productId ||
			link.hasAttribute('download') ||
			(link.target && link.target !== '_self') ||
			!link.closest('.ec-store, .ecwid')
		) {
			return false;
		}

		const targetUrl = new URL(link.href, window.location.href);

		return (
			targetUrl.origin === window.location.origin &&
			targetUrl.href !== window.location.href
		);
	}

	/**
	 * Extract the product ID and card wrapper from a link interaction event.
	 *
	 * @param {Event} event Pointer, keyboard, or click event.
	 * @return {{cardWrap: Element|null, productId: string}|null} Product context, or null.
	 */
	function getProductLinkContext(event) {
		const target = event.target;

		if (!(target instanceof Element)) {
			return null;
		}

		const link = target.closest('a[href]');

		if (!link) {
			return null;
		}

		const productId =
			link
				.closest('[data-product-id]')
				?.getAttribute('data-product-id') ||
			getProductIdFromUrl(link.href);

		if (!shouldHandleProductLink(event, link, productId)) {
			return null;
		}

		return {
			cardWrap: link.closest('[data-product-id]'),
			productId,
		};
	}

	/**
	 * Handle early pointerdown or Enter key intent on a product link.
	 *
	 * @param {Event} event Pointer or keyboard event.
	 */
	function handleProductIntent(event) {
		if (event.type === 'keydown' && event.key !== 'Enter') {
			return;
		}

		const context = getProductLinkContext(event);

		if (!context) {
			return;
		}

		startProductIntent(context.productId, context.cardWrap);
	}

	/**
	 * Handle committed clicks on Ecwid product links.
	 *
	 * @param {Event} event Click event.
	 */
	function handleProductClick(event) {
		const context = getProductLinkContext(event);

		if (!context) {
			return;
		}

		commitProductLoading(context.productId, context.cardWrap);
	}

	/**
	 * Cancel provisional intent feedback when a pointer gesture is aborted.
	 */
	function handleProductIntentCancellation() {
		if (loadingIntentProductId) {
			clearProductLoading();
		}
	}

	/**
	 * Observe DOM mutations to keep loading attributes synced during hydration.
	 */
	function watchEcwidHydration() {
		if (!document.body) {
			return;
		}

		const observer = new MutationObserver(() => {
			syncLoadingSurface();
		});

		observer.observe(document.body, {
			childList: true,
			subtree: true,
		});
	}

	/**
	 * Initialise loading feedback once the document body is available.
	 */
	function initialize() {
		if (initialized || !document.body) {
			return;
		}

		initialized = true;
		ensureLoadingStatus();
		startCurrentProductLoading();
		watchEcwidHydration();
	}

	/**
	 * Run initialisation immediately or wait until `document.body` is created.
	 */
	function initializeWhenBodyExists() {
		if (document.body) {
			initialize();
			return;
		}

		const bodyObserver = new MutationObserver(() => {
			if (document.body) {
				bodyObserver.disconnect();
				initialize();
			}
		});

		bodyObserver.observe(document.documentElement, {
			childList: true,
		});
	}

	window.addEventListener('pointerdown', handleProductIntent, true);
	window.addEventListener(
		'pointercancel',
		handleProductIntentCancellation,
		true
	);
	window.addEventListener('dragstart', handleProductIntentCancellation, true);
	window.addEventListener('keydown', handleProductIntent, true);
	window.addEventListener('click', handleProductClick, true);
	window.addEventListener('pageshow', (event) => {
		if (event.persisted) {
			clearProductLoading();
			startCurrentProductLoading();
		}
	});

	initializeWhenBodyExists();
})();

(function (wp) {
	const { Button, FocalPointPicker, Placeholder, Spinner } = wp.components;
	const { createHigherOrderComponent } = wp.compose;
	const useEntityProp = wp.coreData?.useEntityProp;
	const { useSelect } = wp.data;
	const { domReady } = wp;
	const { createElement, Fragment, useEffect } = wp.element;
	const { addFilter } = wp.hooks;
	const { __ } = wp.i18n;

	const navigationBlockName = 'core/navigation';
	const syncedPatternBlockName = 'core/block';
	const primaryNavigationSlug = 'pns-primary-navigation';
	const ctaNavigationClass = 'pns-cross-site-banner-cta';
	const lightSurfaceEditorClass = 'is-pns-light-surface-template';
	const fullWidthNewsEditorClass = 'is-pns-full-width-news-template';
	const standardPostEditorClass = 'is-pns-standard-post';
	const lightSurfaceTemplates = new Set([
		'page',
		'page-light-surface',
		'page-light-surface-wide-content',
		'page-light-surface-no-contact-form',
		'page-search',
		'single',
		'single-full-width-news',
	]);
	const fullWidthNewsTemplates = new Set(['single-full-width-news']);
	const featuredImageFocusSettings = window.pnsThemeFeaturedImageFocus || {};
	const featuredImageFocusMetaKeys =
		featuredImageFocusSettings.metaKeys || {};
	const featuredImageFocusPostTypes = new Set(
		featuredImageFocusSettings.postTypes || []
	);
	const refSlugAttribute = 'pnsRefSlug';
	const hasFeaturedImageFocusPluginSupport = Boolean(
		wp.coreData?.useEntityProp &&
		wp.editPost?.PluginDocumentSettingPanel &&
		wp.plugins?.registerPlugin
	);
	/*
	 * Editor bridge index:
	 * - pnsRefSlug metadata and live ref resolution for Navigation/synced patterns.
	 * - Theme-owned Navigation overlay cleanup and inspector-panel hiding.
	 * - Navigation block-gap preview variables for CTA and primary nav fixtures.
	 * - Template-specific canvas class parity.
	 * - Featured-image focus panel registration, ordering, and meta updates.
	 * - Template-gated editorial header strapline controls.
	 */

	/**
	 * Determine whether a Navigation block is the cross-site CTA navigation.
	 *
	 * @param {Object} [attributes] Block attributes.
	 * @return {boolean} True when the CTA class is present.
	 */
	const isCtaNavigation = (attributes = {}) =>
		typeof attributes.className === 'string' &&
		attributes.className.split(/\s+/).includes(ctaNavigationClass);

	/**
	 * Determine whether a Navigation block is the theme's primary navigation.
	 *
	 * @param {Object} [attributes] Block attributes.
	 * @return {boolean} True when the primary navigation slug matches.
	 */
	const isPrimaryNavigation = (attributes = {}) =>
		attributes?.[refSlugAttribute] === primaryNavigationSlug;

	/**
	 * Determine whether the theme owns the overlay behaviour for a Navigation block.
	 *
	 * @param {Object} [attributes] Block attributes.
	 * @return {boolean} True for primary or CTA Navigation blocks.
	 */
	const isThemeOwnedOverlayNavigation = (attributes = {}) =>
		isPrimaryNavigation(attributes) || isCtaNavigation(attributes);

	/**
	 * Register the `pnsRefSlug` attribute on Navigation and synced-pattern blocks.
	 *
	 * @param {Object} settings Block type settings.
	 * @param {string} name     Registered block name.
	 * @return {Object} Updated block settings.
	 */
	const addNavigationMetadataAttributes = (settings, name) => {
		if (![navigationBlockName, syncedPatternBlockName].includes(name)) {
			return settings;
		}

		return {
			...settings,
			attributes: {
				...settings.attributes,
				[refSlugAttribute]: {
					type: 'string',
				},
			},
		};
	};

	/**
	 * Select published `wp_navigation` records from the core data store.
	 *
	 * @return {Array|null} Published navigation records, or null while resolving.
	 */
	const useNavigationRecords = () =>
		useSelect(
			(select) =>
				select('core').getEntityRecords('postType', 'wp_navigation', {
					per_page: -1,
					status: 'publish',
					orderby: 'title',
					order: 'asc',
					_fields: 'id,slug,title',
				}),
			[]
		);

	/**
	 * Select published synced pattern (`wp_block`) records from the core data store.
	 *
	 * @return {Array|null} Published synced pattern records, or null while resolving.
	 */
	const useSyncedPatternRecords = () =>
		useSelect(
			(select) =>
				select('core').getEntityRecords('postType', 'wp_block', {
					per_page: -1,
					status: 'publish',
					orderby: 'title',
					order: 'asc',
					_fields: 'id,slug,title',
				}),
			[]
		);

	/**
	 * Find a post record matching a given slug.
	 *
	 * @param {Array|null} records Entity records list.
	 * @param {string}     slug    Target record slug.
	 * @return {Object|undefined} Matching record, if present.
	 */
	const getRecordBySlug = (records, slug) => {
		if (!Array.isArray(records) || !slug) {
			return undefined;
		}

		return records.find((record) => record?.slug === slug);
	};

	/**
	 * Render a loading or missing-reference placeholder for synced pattern slugs.
	 *
	 * @param {Object}  props             Component props.
	 * @param {boolean} props.isResolving Whether entity records are still loading.
	 * @return {Object} React element.
	 */
	const TemplateReferencePlaceholder = ({ isResolving }) =>
		createElement(
			Placeholder,
			{
				className: 'pns-template-reference-placeholder',
				label: __(
					'Synced pattern reference',
					'protestsandsuffragettes'
				),
			},
			isResolving
				? createElement(Spinner)
				: __(
						'The referenced synced pattern could not be found.',
						'protestsandsuffragettes'
					)
		);

	/**
	 * Check whether a CSS spacing value represents zero in all dimensions.
	 *
	 * @param {*} value Candidate CSS spacing string.
	 * @return {boolean} True when the value is an explicit zero spacing.
	 */
	const isZeroCssSpacing = (value) =>
		typeof value === 'string' &&
		/^0(?:px|rem|em|%)?(?:\s+0(?:px|rem|em|%)?)*$/.test(value.trim());

	/**
	 * Resolve a Navigation block's saved blockGap into a CSS gap string.
	 *
	 * @param {string|Object} blockGap       Saved blockGap attribute value.
	 * @param {boolean}       [preserveZero] Whether to keep explicit zero values.
	 * @return {string} CSS gap value, or an empty string.
	 */
	const getNavigationBlockGapValue = (blockGap, preserveZero = false) => {
		if (typeof blockGap === 'string') {
			return isZeroCssSpacing(blockGap) && !preserveZero ? '' : blockGap;
		}

		if (blockGap && typeof blockGap === 'object') {
			const rowGap =
				isZeroCssSpacing(blockGap.top) && !preserveZero
					? ''
					: blockGap.top || '';
			const columnGap =
				isZeroCssSpacing(blockGap.left) && !preserveZero
					? ''
					: blockGap.left || '';

			if (rowGap && columnGap) {
				return `${rowGap} ${columnGap}`;
			}

			return columnGap || rowGap;
		}

		return '';
	};

	const withCtaNavigationOverlayCleanup = createHigherOrderComponent(
		(BlockEdit) => (props) => {
			const { setAttributes } = props;
			const shouldClean =
				navigationBlockName === props.name &&
				isCtaNavigation(props.attributes);
			const {
				customOverlayBackgroundColor,
				customOverlayTextColor,
				overlay,
				overlayBackgroundColor,
				overlayMenu,
				overlayTextColor,
			} = props.attributes || {};

			useEffect(() => {
				if (!shouldClean) {
					return;
				}

				if (
					overlayMenu === 'never' &&
					!customOverlayBackgroundColor &&
					!customOverlayTextColor &&
					!overlay &&
					!overlayBackgroundColor &&
					!overlayTextColor
				) {
					return;
				}

				setAttributes({
					customOverlayBackgroundColor: undefined,
					customOverlayTextColor: undefined,
					overlay: undefined,
					overlayBackgroundColor: undefined,
					overlayMenu: 'never',
					overlayTextColor: undefined,
				});
			}, [
				shouldClean,
				customOverlayBackgroundColor,
				customOverlayTextColor,
				overlay,
				overlayBackgroundColor,
				overlayMenu,
				overlayTextColor,
				setAttributes,
			]);

			return createElement(BlockEdit, props);
		},
		'withCtaNavigationOverlayCleanup'
	);

	const withNavigationOverlayTemplateCleanup = createHigherOrderComponent(
		(BlockEdit) => (props) => {
			const { setAttributes } = props;
			const shouldClean =
				navigationBlockName === props.name &&
				isPrimaryNavigation(props.attributes);
			const { hasIcon, icon, overlay } = props.attributes || {};

			useEffect(() => {
				if (
					!shouldClean ||
					(!overlay && !icon && hasIcon === undefined)
				) {
					return;
				}

				setAttributes({
					hasIcon: undefined,
					icon: undefined,
					overlay: undefined,
				});
			}, [shouldClean, hasIcon, icon, overlay, setAttributes]);

			return createElement(BlockEdit, props);
		},
		'withNavigationOverlayTemplateCleanup'
	);

	const withNavigationRefSlugResolution = createHigherOrderComponent(
		(BlockEdit) => (props) => {
			const refSlug = props.attributes?.[refSlugAttribute];
			const navigations = useNavigationRecords();
			const syncedPatterns = useSyncedPatternRecords();
			const isReferenceBackedBlock = [
				navigationBlockName,
				syncedPatternBlockName,
			].includes(props.name);
			const hasSlugReference =
				typeof refSlug === 'string' && refSlug.length > 0;
			const records =
				navigationBlockName === props.name
					? navigations
					: syncedPatterns;
			const refRecord =
				navigationBlockName === props.name
					? getRecordBySlug(navigations, refSlug)
					: getRecordBySlug(syncedPatterns, refSlug);
			const shouldResolve =
				isReferenceBackedBlock && hasSlugReference && refRecord?.id;

			if (
				syncedPatternBlockName === props.name &&
				hasSlugReference &&
				!refRecord?.id
			) {
				return createElement(TemplateReferencePlaceholder, {
					isResolving: !Array.isArray(records),
				});
			}

			const resolvedProps = shouldResolve
				? {
						...props,
						attributes: {
							...props.attributes,
							ref: refRecord.id,
						},
					}
				: props;

			return createElement(BlockEdit, resolvedProps);
		},
		'withNavigationRefSlugResolution'
	);

	const withNavigationGapPreview = createHigherOrderComponent(
		(BlockListBlock) => (props) => {
			const className = props.attributes?.className || '';
			const isCta = className.split(/\s+/).includes(ctaNavigationClass);
			const savedBlockGap = props.attributes?.style?.spacing?.blockGap;
			const blockGap = getNavigationBlockGapValue(savedBlockGap, !isCta);
			const ctaBlockGap = isCta
				? getNavigationBlockGapValue(savedBlockGap)
				: '';

			if (
				navigationBlockName !== props.name ||
				(!blockGap && !ctaBlockGap)
			) {
				return createElement(BlockListBlock, props);
			}

			return createElement(BlockListBlock, {
				...props,
				wrapperProps: {
					...props.wrapperProps,
					style: {
						...props.wrapperProps?.style,
						...(blockGap
							? {
									'--pns--navigation--gap': blockGap,
								}
							: {}),
						...(ctaBlockGap
							? {
									'--pns--cross-site-banner-cta-gap':
										ctaBlockGap,
								}
							: {}),
					},
				},
			});
		},
		'withNavigationGapPreview'
	);

	/**
	 * Toggle visibility attributes on a core Navigation overlay inspector panel.
	 *
	 * @param {HTMLElement} panel    Inspector panel element.
	 * @param {boolean}     isHidden Whether the panel should be hidden.
	 */
	const setNavigationOverlayPanelHidden = (panel, isHidden) => {
		panel.classList.toggle('is-pns-navigation-overlay-panel', isHidden);
		panel.hidden = isHidden;

		if (isHidden) {
			panel.setAttribute('aria-hidden', 'true');
			return;
		}

		panel.removeAttribute('aria-hidden');
	};

	/**
	 * Read the currently selected block from the block editor store.
	 *
	 * @return {Object|null|undefined} Selected block object, if any.
	 */
	const getSelectedBlock = () => {
		const blockEditorStore = wp.data.select('core/block-editor');

		return blockEditorStore?.getSelectedBlock?.();
	};

	/**
	 * Identify whether an inspector panel is WordPress's core Overlay panel.
	 *
	 * @param {Element} panel Inspector panel element.
	 * @return {boolean} True when the panel controls Navigation overlays.
	 */
	const isCoreNavigationOverlayPanel = (panel) => {
		if (
			panel.querySelector(
				[
					'.wp-block-navigation__overlay-selector',
					'.wp-block-navigation__overlay-menu-preview',
					'.wp-block-navigation__overlay-preview',
					'.wp-block-navigation__deleted-overlay-warning',
				].join(',')
			)
		) {
			return true;
		}

		const title = panel.querySelector(
			'.components-panel__body-title button, .components-panel__body-title'
		);

		return title?.textContent?.trim() === __('Overlay');
	};

	/**
	 * Hide or restore the core Overlay panel based on the selected Navigation block.
	 */
	const refreshNavigationOverlayPanelVisibility = () => {
		const selectedBlock = getSelectedBlock();
		const isNavigationSelected =
			selectedBlock?.name === navigationBlockName &&
			isThemeOwnedOverlayNavigation(selectedBlock?.attributes);

		document
			.querySelectorAll(
				'.components-panel__body.is-pns-navigation-overlay-panel'
			)
			.forEach((panel) => setNavigationOverlayPanelHidden(panel, false));

		if (!isNavigationSelected) {
			return;
		}

		document
			.querySelectorAll('.components-panel__body')
			.forEach((panel) => {
				if (isCoreNavigationOverlayPanel(panel)) {
					setNavigationOverlayPanelHidden(panel, true);
				}
			});
	};

	/**
	 * Subscribe to store and DOM changes to keep Overlay panel visibility updated.
	 */
	const observeNavigationOverlayPanel = () => {
		let isRefreshScheduled = false;
		/**
		 * Queue a single animation-frame refresh of Overlay panel visibility.
		 */
		const scheduleRefresh = () => {
			if (isRefreshScheduled) {
				return;
			}

			isRefreshScheduled = true;
			window.requestAnimationFrame(() => {
				isRefreshScheduled = false;
				refreshNavigationOverlayPanelVisibility();
			});
		};

		wp.data.subscribe(scheduleRefresh);

		if (document.body) {
			new MutationObserver(scheduleRefresh).observe(document.body, {
				childList: true,
				subtree: true,
			});
		}

		scheduleRefresh();
	};

	/**
	 * Resolve the effective template slug for the currently edited post.
	 *
	 * @return {string} Template slug, or an empty string.
	 */
	const getEditedPostTemplate = () => {
		const editorStore = wp.data.select('core/editor');
		const template =
			editorStore?.getEditedPostAttribute?.('template') ||
			editorStore?.getCurrentPost?.()?.template ||
			'';

		if (template && 'default' !== template) {
			return template;
		}

		const postType =
			editorStore?.getCurrentPostType?.() ||
			editorStore?.getCurrentPost?.()?.type ||
			'';
		const defaultTemplateByPostType = {
			page: 'page',
			post: 'single',
		};

		return defaultTemplateByPostType[postType] || '';
	};

	/**
	 * Read the post type slug of the currently edited post.
	 *
	 * @return {string} Post type slug, or an empty string.
	 */
	const getEditedPostType = () => {
		const editorStore = wp.data.select('core/editor');

		return (
			editorStore?.getCurrentPostType?.() ||
			editorStore?.getCurrentPost?.()?.type ||
			''
		);
	};

	/**
	 * Sync template-specific surface classes onto the editor and canvas body.
	 */
	const updateLightSurfaceEditorCanvas = () => {
		const editedPostTemplate = getEditedPostTemplate();
		const isStandardPost = 'post' === getEditedPostType();
		const isLightSurfaceTemplate =
			lightSurfaceTemplates.has(editedPostTemplate);
		const isFullWidthNewsTemplate =
			fullWidthNewsTemplates.has(editedPostTemplate);
		const editorCanvas = document.querySelector(
			'iframe[name="editor-canvas"]'
		);
		const editorCanvasBody = editorCanvas?.contentDocument?.body;

		document.body.classList.toggle(
			lightSurfaceEditorClass,
			isLightSurfaceTemplate
		);
		editorCanvasBody?.classList.toggle(
			lightSurfaceEditorClass,
			isLightSurfaceTemplate
		);
		document.body.classList.toggle(
			fullWidthNewsEditorClass,
			isFullWidthNewsTemplate
		);
		editorCanvasBody?.classList.toggle(
			fullWidthNewsEditorClass,
			isFullWidthNewsTemplate
		);
		document.body.classList.toggle(standardPostEditorClass, isStandardPost);
		editorCanvasBody?.classList.toggle(
			standardPostEditorClass,
			isStandardPost
		);
	};

	/**
	 * Watch editor store and DOM mutations to maintain canvas surface classes.
	 */
	const observeLightSurfaceEditorCanvas = () => {
		let isRefreshScheduled = false;
		/**
		 * Queue a single animation-frame update of editor canvas classes.
		 */
		const scheduleRefresh = () => {
			if (isRefreshScheduled) {
				return;
			}

			isRefreshScheduled = true;
			window.requestAnimationFrame(() => {
				isRefreshScheduled = false;
				updateLightSurfaceEditorCanvas();
			});
		};

		wp.data.subscribe(scheduleRefresh);

		if (document.body) {
			new MutationObserver(scheduleRefresh).observe(document.body, {
				childList: true,
				subtree: true,
			});
		}

		scheduleRefresh();
	};

	/**
	 * Select the current post type for the featured-image focus panel.
	 *
	 * @return {string} Current post type slug.
	 */
	const useFeaturedImageFocusPostType = () =>
		useSelect((select) => {
			const editor = select('core/editor');

			return (
				editor?.getCurrentPostType?.() ||
				editor?.getCurrentPost?.()?.type ||
				''
			);
		}, []);

	/**
	 * Select the featured media attachment ID for the current post.
	 *
	 * @return {number} Featured media attachment ID, or 0.
	 */
	const useFeaturedImageFocusMediaId = () =>
		useSelect(
			(select) =>
				select('core/editor')?.getEditedPostAttribute?.(
					'featured_media'
				) || 0,
			[]
		);

	/**
	 * Select the attachment record for a featured image media ID.
	 *
	 * @param {number} mediaId Attachment ID.
	 * @return {Object|null} Media entity record, or null.
	 */
	const useFeaturedImageFocusMedia = (mediaId) =>
		useSelect(
			(select) => (mediaId ? select('core')?.getMedia?.(mediaId) : null),
			[mediaId]
		);

	/**
	 * Clamp a focal-point coordinate to the [0, 1] range with a 0.5 fallback.
	 *
	 * @param {*} value Candidate numeric coordinate.
	 * @return {number} Clamped focal-point coordinate.
	 */
	const normalizeFeaturedImageFocusCoordinate = (value) => {
		const number = parseFloat(value);

		if (!Number.isFinite(number)) {
			return 0.5;
		}

		return Math.min(1, Math.max(0, number));
	};

	/**
	 * Move the featured-image focus panel to the top of its sidebar container.
	 */
	const moveFeaturedImageFocusPanelFirst = () => {
		const panel = document.querySelector(
			'.components-panel__body.pns-featured-image-focus-panel'
		);
		const panelContainer = panel?.parentElement;
		const firstPanel = panelContainer?.querySelector(
			'.components-panel__body'
		);

		if (!panel || !panelContainer || !firstPanel || firstPanel === panel) {
			return;
		}

		panelContainer.insertBefore(panel, firstPanel);
	};

	/**
	 * Position the Jetpack SEO panel directly after the Tags panel.
	 */
	const moveJetpackSeoPanelBelowTags = () => {
		const seoPanel = document.querySelector(
			'.components-panel__body.jetpack-seo-panel'
		);
		const panelContainer = seoPanel?.parentElement;
		const tagsPanel = Array.from(panelContainer?.children || []).find(
			(panel) =>
				panel.classList?.contains('components-panel__body') &&
				panel.querySelector('button')?.textContent?.trim() === 'Tags'
		);

		if (
			!seoPanel ||
			!tagsPanel ||
			seoPanel.previousElementSibling === tagsPanel
		) {
			return;
		}

		tagsPanel.insertAdjacentElement('afterend', seoPanel);
	};

	/**
	 * Observe sidebar DOM mutations to preserve document panel ordering.
	 */
	const observeFeaturedImageFocusPanelPosition = () => {
		let isRefreshScheduled = false;
		/**
		 * Queue a single animation-frame pass to reorder document sidebar panels.
		 */
		const scheduleRefresh = () => {
			if (isRefreshScheduled) {
				return;
			}

			isRefreshScheduled = true;
			window.requestAnimationFrame(() => {
				isRefreshScheduled = false;
				moveFeaturedImageFocusPanelFirst();
				moveJetpackSeoPanelBelowTags();
			});
		};

		if (document.body) {
			new MutationObserver(scheduleRefresh).observe(document.body, {
				childList: true,
				subtree: true,
			});
		}

		scheduleRefresh();
	};

	/**
	 * Render the featured-image focal-point document setting panel.
	 *
	 * @return {Object|null} Panel React element, or null when unsupported.
	 */
	const FeaturedImageFocusPanel = () => {
		const postType = useFeaturedImageFocusPostType();
		const mediaId = useFeaturedImageFocusMediaId();
		const media = useFeaturedImageFocusMedia(mediaId);
		const [meta, setMeta] = useEntityProp(
			'postType',
			postType || 'post',
			'meta'
		);
		const xMetaKey = featuredImageFocusMetaKeys.x;
		const yMetaKey = featuredImageFocusMetaKeys.y;
		const isSupportedPostType =
			postType && featuredImageFocusPostTypes.has(postType);

		if (
			!isSupportedPostType ||
			!xMetaKey ||
			!yMetaKey ||
			!Number.isFinite(Number(mediaId)) ||
			Number(mediaId) <= 0
		) {
			return null;
		}

		const focusPoint = {
			x: normalizeFeaturedImageFocusCoordinate(meta?.[xMetaKey]),
			y: normalizeFeaturedImageFocusCoordinate(meta?.[yMetaKey]),
		};
		const imageUrl =
			media?.source_url || media?.media_details?.sizes?.full?.source_url;

		if (!imageUrl) {
			return null;
		}

		return createElement(
			wp.editPost.PluginDocumentSettingPanel,
			{
				className: 'pns-featured-image-focus-panel',
				name: 'pns-featured-image-focus',
				title: __('Featured image focus', 'protestsandsuffragettes'),
			},
			createElement(
				Fragment,
				null,
				createElement(FocalPointPicker, {
					label: __('Focus point', 'protestsandsuffragettes'),
					url: imageUrl,
					value: focusPoint,
					onChange(value) {
						setMeta({
							...meta,
							[xMetaKey]: normalizeFeaturedImageFocusCoordinate(
								value?.x
							),
							[yMetaKey]: normalizeFeaturedImageFocusCoordinate(
								value?.y
							),
						});
					},
				}),
				createElement(
					Button,
					{
						variant: 'secondary',
						onClick() {
							setMeta({
								...meta,
								[xMetaKey]: 0.5,
								[yMetaKey]: 0.5,
							});
						},
					},
					__('Reset to center', 'protestsandsuffragettes')
				)
			)
		);
	};

	addFilter(
		'blocks.registerBlockType',
		'pns/navigation-metadata-attributes',
		addNavigationMetadataAttributes
	);

	addFilter(
		'editor.BlockEdit',
		'pns/navigation-ref-slug-resolution',
		withNavigationRefSlugResolution
	);

	addFilter(
		'editor.BlockEdit',
		'pns/cta-navigation-overlay-cleanup',
		withCtaNavigationOverlayCleanup
	);

	addFilter(
		'editor.BlockEdit',
		'pns/navigation-overlay-template-cleanup',
		withNavigationOverlayTemplateCleanup
	);

	addFilter(
		'editor.BlockListBlock',
		'pns/navigation-gap-preview',
		withNavigationGapPreview
	);

	domReady(() => {
		observeNavigationOverlayPanel();
		observeLightSurfaceEditorCanvas();
		observeFeaturedImageFocusPanelPosition();
	});

	if (hasFeaturedImageFocusPluginSupport) {
		wp.plugins.registerPlugin('pns-featured-image-focus', {
			render: FeaturedImageFocusPanel,
		});
	}
})(window.wp);

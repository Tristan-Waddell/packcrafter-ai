/**
 * Mobile Device Detection and Blocking
 *
 * Detects mobile devices and displays a "not supported" message.
 * Keeps background effects (grid, particles) for consistency.
 */

(function() {
    'use strict';

    /**
     * Detect if the user is on a mobile device
     * Uses both user agent and screen width for detection
     */
    function isMobileDevice() {
        // Check user agent
        const userAgent = navigator.userAgent || navigator.vendor || window.opera;
        const mobileRegex = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i;
        const isMobileUA = mobileRegex.test(userAgent.toLowerCase());

        // Check screen width (tablets and phones)
        const isMobileWidth = window.innerWidth <= 768;

        // Also check for touch support
        const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

        return isMobileUA || (isMobileWidth && isTouchDevice);
    }

    /**
     * Show mobile-only content and hide everything else
     */
    function showMobileBlocker() {
        // Hide all body content except backgrounds
        document.body.style.overflow = 'hidden';

        // Create mobile blocker overlay
        const mobileBlocker = document.createElement('div');
        mobileBlocker.id = 'mobile-blocker';
        mobileBlocker.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            z-index: 9999;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 1rem;
            background: var(--bg-primary, #0f172a);
        `;

        mobileBlocker.innerHTML = `
            <div style="text-align: center; max-width: 500px; width: 100%;">
                <!-- Logo Header -->
                <div style="margin-bottom: 2rem;">
                    <h1 style="font-size: 2rem; font-weight: 800; color: var(--text-primary, #f8fafc); margin: 0;">
                        packcrafter<span style="color: #22c55e;">.ai</span>
                    </h1>
                </div>

                <!-- Card Message -->
                <div style="
                    background: var(--bg-card, #1e293b);
                    border: 1px solid var(--border, #334155);
                    border-radius: 12px;
                    padding: 2rem 1.5rem;
                    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.3);
                ">
                    <!-- Mobile Icon -->
                    <div style="margin-bottom: 1.5rem;">
                        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" style="margin: 0 auto; display: block;">
                            <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                            <line x1="12" y1="18" x2="12.01" y2="18"></line>
                        </svg>
                    </div>

                    <h2 style="
                        font-size: 1.5rem;
                        font-weight: 700;
                        color: var(--text-primary, #f8fafc);
                        margin: 0 0 1rem 0;
                    ">
                        Mobile Not Supported
                    </h2>

                    <p style="
                        color: var(--text-secondary, #94a3b8);
                        line-height: 1.6;
                        margin: 0;
                        font-size: 1rem;
                    ">
                        packcrafter.ai does not support mobile devices. Please visit us on a desktop or laptop computer for the full experience.
                    </p>
                </div>

                <!-- Footer -->
                <p style="
                    color: var(--text-secondary, #64748b);
                    font-size: 0.875rem;
                    margin-top: 2rem;
                ">
                    &copy; 2026 packcrafter.ai
                </p>
            </div>
        `;

        // Insert blocker at the beginning of body (after backgrounds)
        const backgrounds = document.querySelector('.bg-grid');
        if (backgrounds && backgrounds.parentNode) {
            backgrounds.parentNode.insertBefore(mobileBlocker, backgrounds.nextSibling);
        } else {
            document.body.insertBefore(mobileBlocker, document.body.firstChild);
        }

        // Hide all other content
        const allElements = document.body.children;
        for (let i = 0; i < allElements.length; i++) {
            const element = allElements[i];
            // Keep background elements and mobile blocker visible
            if (element.id !== 'mobile-blocker' &&
                element.id !== 'particles-js' &&
                !element.classList.contains('bg-grid')) {
                element.style.display = 'none';
            }
        }

        // Keep particles background active if it exists
        const particlesContainer = document.getElementById('particles-js');
        if (particlesContainer) {
            particlesContainer.style.display = 'block';
        }

        // Keep grid background active if it exists
        const gridBackground = document.querySelector('.bg-grid');
        if (gridBackground) {
            gridBackground.style.display = 'block';
            gridBackground.classList.add('active');
        }
    }

    // Run detection when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            if (isMobileDevice()) {
                showMobileBlocker();
            }
        });
    } else {
        // DOM already loaded
        if (isMobileDevice()) {
            showMobileBlocker();
        }
    }

    // Also check on window resize (orientation changes)
    window.addEventListener('resize', function() {
        if (isMobileDevice() && !document.getElementById('mobile-blocker')) {
            showMobileBlocker();
        }
    });
})();

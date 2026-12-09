
(function addDonateNavigation() {
    const donateLink = document.createElement("a");

    donateLink.href = "donate.html";
    donateLink.textContent = "❤️ Donate";
    donateLink.setAttribute("aria-label", "Support ND TOOLS");

    const nav = document.querySelector(".nav-links");

    if (nav && !nav.querySelector('a[href="donate.html"]')) {
        nav.appendChild(donateLink);
    }

    const footer = document.querySelector(".footer-content");

    if (footer && !footer.querySelector(".footer-donate-link")) {
        const footerLink = document.createElement("a");

        footerLink.href = "donate.html";
        footerLink.textContent = "❤️ Support ND TOOLS";
        footerLink.className = "footer-donate-link";

        footerLink.style.color = "var(--primary)";
        footerLink.style.fontWeight = "700";
        footerLink.style.textDecoration = "none";

        footer.appendChild(footerLink);
    }
})();

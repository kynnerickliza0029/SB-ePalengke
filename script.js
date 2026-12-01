import { auth, db, storage, functions } from "./firebase.js";
import {
  FacebookAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getIdTokenResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getDownloadURL, ref, uploadBytes } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

const ADMIN_EMAIL = "admin@sbepalengke.com";

function normalizedRole(role) {
  return String(role || "").trim().toLowerCase();
}

function isCompletedOrderStatus(status) {
  return ["completed", "successful"].includes(String(status || "").trim().toLowerCase());
}

async function loadUserProfile(user, options = {}) {
  const currentUser = auth.currentUser?.uid === user.uid ? auth.currentUser : user;
  const token = await getIdTokenResult(currentUser);
  const userRef = doc(db, "users", currentUser.uid);
  const applicationRef = doc(db, "vendorApplications", currentUser.uid);
  const [profileSnapshot, applicationSnapshot] = await Promise.all([getDoc(userRef), getDoc(applicationRef)]);
  const profile = profileSnapshot.exists() ? profileSnapshot.data() : null;
  const role = normalizedRole(profile?.role);
  const email = currentUser.email || profile?.email || "";
  const isNamedAdmin = email.toLowerCase() === ADMIN_EMAIL && currentUser.emailVerified;

  if (role === "admin" || token.claims.admin === true || isNamedAdmin) {
    const adminProfile = { ...(profile || {}), uid: currentUser.uid, email: email, name: profile?.name || currentUser.displayName || "Administrator", role: "admin", status: "active" };
    if (!profileSnapshot.exists()) await setDoc(userRef, { ...adminProfile, createdAt: serverTimestamp() });
    else if (role !== "admin" || profile.status !== "active") await updateDoc(userRef, { role: "admin", status: "active", updatedAt: serverTimestamp() });
    return adminProfile;
  }

  const application = applicationSnapshot.exists() ? applicationSnapshot.data() : null;
  const applicationStatus = normalizedRole(application?.status);
  if (application?.vendorUid === currentUser.uid && ["pending", "approved", "rejected"].includes(applicationStatus)) {
    const vendorProfile = { ...(profile || {}), uid: currentUser.uid, email: email || application.email || "", name: profile?.name || application.name || currentUser.displayName || "Vendor", role: "vendor", status: applicationStatus, businessName: application.businessName || profile?.businessName || "" };
    if (!profileSnapshot.exists()) await setDoc(userRef, { ...vendorProfile, createdAt: serverTimestamp() });
    else if (role !== "vendor" || normalizedRole(profile.status) !== applicationStatus) await updateDoc(userRef, { role: "vendor", status: applicationStatus, updatedAt: serverTimestamp() });
    return vendorProfile;
  }

  if (profileSnapshot.exists()) return { ...profile, uid: currentUser.uid, role: role };
  if (email.toLowerCase() === ADMIN_EMAIL && !currentUser.emailVerified) throw new Error("Verify the administrator email address before creating its marketplace profile.");
  if (!email) throw new Error("This sign-in provider did not return an email address for the marketplace profile.");

  if (normalizedRole(options.requestedRole) === "vendor") {
    const details = options.vendorDetails || {};
    const files = Array.from(details.files || []);
    if (files.length < 1 || files.length > 5) throw new Error("Upload 1 to 5 supporting documents.");
    if (files.some((file) => file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type))) {
      throw new Error("Documents must be PDF, JPG, or PNG files under 10 MB each.");
    }
    const name = String(details.name || currentUser.displayName || email.split("@")[0]).trim();
    const uploaded = [];
    for (const file of files) {
      const path = "vendor-documents/" + currentUser.uid + "/" + Date.now() + "-" + file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      await uploadBytes(ref(storage, path), file, { contentType: file.type });
      uploaded.push({ name: file.name, path: path, contentType: file.type });
    }
    const vendorProfile = { uid: currentUser.uid, email: email, name: name, role: "vendor", status: "pending", businessName: details.businessName, createdAt: serverTimestamp() };
    const vendorApplication = {
      vendorUid: currentUser.uid,
      name: name,
      email: email,
      businessName: details.businessName,
      category: details.category,
      phone: details.phone,
      address: details.address,
      documents: uploaded,
      status: "pending",
      createdAt: serverTimestamp(),
    };
    const batch = writeBatch(db);
    batch.set(userRef, vendorProfile);
    batch.set(applicationRef, vendorApplication);
    await batch.commit();
    return vendorProfile;
  }

  const customerProfile = { uid: currentUser.uid, email: email, name: currentUser.displayName || email.split("@")[0], role: "customer", status: "active", createdAt: serverTimestamp() };
  await setDoc(userRef, customerProfile);
  return customerProfile;
}

//Home form Page
/* =============================== */

(() => {
  const accountLink = document.getElementById("account-link");
  const accountDropdown = document.getElementById("account-dropdown");
  const accountDialog = document.getElementById("account-dialog");
  if (accountLink) {
    try {
      const signedInEmail = sessionStorage.getItem("sb-epalengke-auth-email");
      const signedInRole = sessionStorage.getItem("sb-epalengke-auth-role");
      if (signedInEmail) {
        const profileImage = document.createElement("img");
        profileImage.alt = "";
        if (signedInRole === "admin") {
          profileImage.src = "assets/admin.jpg";
        } else {
          profileImage.src =
            "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' fill='%23e4f2e8'/%3E%3Ccircle cx='20' cy='15' r='7' fill='%23218b5a'/%3E%3Cpath d='M7 39c1-9 6-14 13-14s12 5 13 14' fill='%23218b5a'/%3E%3C/svg%3E";
        }
        accountLink.classList.add("admin-profile-link");
        accountLink.href = "#account-dropdown";
        accountLink.setAttribute("aria-label", "Open account menu");
        accountLink.setAttribute("aria-haspopup", "menu");
        accountLink.setAttribute("aria-expanded", "false");
        accountLink.title = "Account menu";
        accountLink.replaceChildren(profileImage);

        accountLink.addEventListener("click", (event) => {
          event.preventDefault();
          accountDropdown.hidden = !accountDropdown.hidden;
          accountLink.setAttribute(
            "aria-expanded",
            String(!accountDropdown.hidden),
          );
          if (!accountDropdown.hidden) {
            accountDropdown.querySelector("[role='menuitem']").focus();
          }
        });

        document.addEventListener("click", (event) => {
          if (!event.target.closest(".account-menu-wrap")) {
            accountDropdown.hidden = true;
            accountLink.setAttribute("aria-expanded", "false");
          }
        });

        document.addEventListener("keydown", (event) => {
          if (event.key === "Escape" && !accountDropdown.hidden) {
            accountDropdown.hidden = true;
            accountLink.setAttribute("aria-expanded", "false");
            accountLink.focus();
          }
        });

        const profileNameInput = document.getElementById("account-name-input");
        const profileView = document.getElementById("account-profile-view");
        const ordersView = document.getElementById("account-orders-view");
        const profileForm = document.getElementById("account-profile-form");
        const settingsForm = document.getElementById("account-settings-form");
        const dialogTitle = document.getElementById("account-dialog-title");
        const dialogStatus = document.getElementById("account-dialog-status");
        const marketUpdatesSetting = document.getElementById(
          "market-updates-setting",
        );

        function getAccountName() {
          return auth.currentUser?.displayName ||
            sessionStorage.getItem("sb-epalengke-profile-name") ||
            (signedInRole === "admin" ? "Administrator" : signedInEmail.split("@")[0]);
        }

        onAuthStateChanged(auth, (user) => {
          if (!user || !ordersView) return;
          const ordersTarget = document.getElementById("customer-orders-list");
          onSnapshot(query(collection(db, "orders"), where("customerUid", "==", user.uid)), (snapshot) => {
            ordersTarget.replaceChildren();
            if (snapshot.empty) {
              ordersTarget.textContent = "You have not placed any orders yet.";
              return;
            }
            snapshot.docs.forEach((orderDocument) => {
              const order = orderDocument.data();
              const item = document.createElement("p");
              item.textContent = "Order #" + orderDocument.id.slice(-8).toUpperCase() + " \u00B7 " + (order.status || "pending") + " \u00B7 \u20B1" + Number(order.total || 0).toFixed(2);
              ordersTarget.append(item);
            });
          }, (error) => {
            console.error("Could not load customer orders.", error);
            ordersTarget.textContent = "Orders could not be loaded. Please try again later.";
          });
        });

        function openAccountDialog(action) {
          accountDropdown.hidden = true;
          accountLink.setAttribute("aria-expanded", "false");
          profileView.hidden = action !== "profile";
          ordersView.hidden = action !== "orders";
          profileForm.hidden = action !== "edit";
          settingsForm.hidden = action !== "settings";
          dialogStatus.textContent = "";

          if (action === "profile") {
            dialogTitle.textContent = "My Profile";
            document.getElementById("account-profile-name").textContent =
              getAccountName();
            document.getElementById("account-profile-email").textContent =
              signedInEmail;
          } else if (action === "edit") {
            dialogTitle.textContent = "Edit Profile";
            profileNameInput.value = getAccountName();
          } else if (action === "orders") {
            dialogTitle.textContent = "My Orders";
          } else {
            dialogTitle.textContent = "Settings";
            marketUpdatesSetting.checked =
              localStorage.getItem("sb-epalengke-market-updates") === "true";
          }
          accountDialog.showModal();
        }

        accountDropdown.addEventListener("click", (event) => {
          const action = event.target.closest("[data-account-action]")?.dataset
            .accountAction;
          if (!action) return;
          if (action === "logout") {
            signOut(auth).then(() => {
              sessionStorage.removeItem("sb-epalengke-auth-email");
              sessionStorage.removeItem("sb-epalengke-auth-role");
              window.location.href = "index.html";
            }).catch((error) => {
              console.error("Could not sign out.", error);
              dialogStatus.textContent = "Sign out failed. Please try again.";
            });
            return;
          }
          openAccountDialog(action);
        });

        profileForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          const name = profileNameInput.value.trim();
          if (!name || !auth.currentUser) return;
          try {
            await updateDoc(doc(db, "users", auth.currentUser.uid), { name: name, updatedAt: serverTimestamp() });
            await updateProfile(auth.currentUser, { displayName: name });
            document.getElementById("account-profile-name").textContent = name;
            dialogStatus.textContent = "Profile saved to your account.";
          } catch (error) {
            console.error("Could not update the account profile.", error);
            dialogStatus.textContent = "Unable to save your profile. Check your Firebase connection and permissions.";
          }
        });

        settingsForm.addEventListener("submit", (event) => {
          event.preventDefault();
          try {
            localStorage.setItem(
              "sb-epalengke-market-updates",
              String(marketUpdatesSetting.checked),
            );
            dialogStatus.textContent = "Settings saved.";
          } catch (error) {
            dialogStatus.textContent =
              "Unable to save settings in this browser.";
          }
        });

        document
          .getElementById("close-account-dialog")
          .addEventListener("click", () => accountDialog.close());
      }
    } catch (error) {
      console.warn("Could not check the signed-in account.", error);
    }
  }

  const splash = document.getElementById("site-splash");
  if (splash) {
    const welcomeBack =
      new URLSearchParams(window.location.search).get("welcome") === "1";
    if (welcomeBack) {
      document.getElementById("splash-message").textContent =
        "Welcome back! Login successful.";
    }

    window.setTimeout(() => {
      splash.classList.add("is-hidden");
      window.setTimeout(() => splash.remove(), 500);
    }, 1100);
  }

  if (!document.getElementById("search-form")) return;

  const revealTargets = document.querySelectorAll(
    ".about-inner, .market-section, .footer-main, .footer-bottom",
  );
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    revealTargets.forEach((element) => element.classList.add("scroll-reveal"));
    document.body.classList.add("scroll-reveals-ready");

    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );

    revealTargets.forEach((element) => revealObserver.observe(element));
  }

  const nav = document.getElementById("primary-nav");
  const menuToggle = document.getElementById("menu-toggle");
  const mobileSidebar = document.getElementById("mobile-sidebar");
  const mobileSidebarBackdrop = document.getElementById(
    "mobile-sidebar-backdrop",
  );
  const searchInput = document.getElementById("product-search");
  const productGrid = document.getElementById("product-grid");
  const emptyState = document.getElementById("empty-state");
  const categoryButtons = [...document.querySelectorAll(".category-card")];
  const cartDrawer = document.getElementById("cart-drawer");
  const cartBackdrop = document.getElementById("cart-backdrop");
  const cartItems = document.getElementById("cart-items");
  const cartCount = document.getElementById("cart-count");
  const mobileCartCount = document.getElementById("mobile-cart-count");
  const newsletterForm = document.getElementById("newsletter-form");
  const newsletterEmail = document.getElementById("newsletter-email");
  const newsletterStatus = document.getElementById("newsletter-status");
  const infoDialog = document.getElementById("info-dialog");
  const infoTitle = document.getElementById("info-title");
  const infoCopy = document.getElementById("info-copy");
  let activeCategory = "";
  const infoContent = {
    checkout: [
      "Checkout is not available yet",
      "Your cart is saved on this device. Online checkout has not been connected yet.",
    ],
    terms: [
      "Terms & Condition",
      "This community-market preview shares sample product listings. Vendor availability, prices, and service arrangements must be confirmed before an order is fulfilled.",
    ],
    shipping: [
      "Shipping Policy",
      "Delivery options and timing depend on the participating local vendor. Please confirm the fulfillment method before checkout.",
    ],
    privacy: [
      "Privacy Policy",
      "This static preview does not send or store newsletter addresses or account details. Sign-in requires the separate account service.",
    ],
    refund: [
      "Refund Policy",
      "Refund and return arrangements should be confirmed with the participating vendor before completing an order.",
    ],
  };
  const storageKey = "sb-epalengke-cart";
  let cart = [];
  const productCatalog = new Map();
  try {
    const savedCart = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(savedCart)) {
      cart = savedCart.filter(
        (item) =>
          item &&
          typeof item.name === "string" &&
          Number.isInteger(item.quantity) &&
          item.quantity > 0,
      );
    }
  } catch (error) {
    console.warn("Could not restore the saved cart.", error);
  }

  function renderCart() {
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    cartCount.textContent = String(count);
    if (mobileCartCount) mobileCartCount.textContent = String(count);
    cartItems.replaceChildren();
    if (!cart.length) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Your cart is empty. Browse the market to find something fresh.";
      cartItems.append(empty);
      return;
    }
    cart.forEach((item) => {
      const row = document.createElement("div");
      row.className = "cart-row";
      const name = document.createElement("strong");
      name.textContent = item.name;
      const controls = document.createElement("div");
      controls.className = "cart-quantity-controls";
      ["decrease", "increase", "remove"].forEach((action) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.cartAction = action;
        button.dataset.productId = item.productId || "";
        button.dataset.productName = item.name;
        button.textContent = action === "decrease" ? "\u2212" : action === "increase" ? "+" : "Remove";
        button.setAttribute("aria-label", action + " " + item.name);
        if (action === "remove") button.className = "cart-remove";
        controls.append(button);
      });
      const quantity = document.createElement("span");
      quantity.className = "cart-quantity";
      quantity.textContent = String(item.quantity);
      controls.insertBefore(quantity, controls.children[1]);
      const product = productCatalog.get(item.productId);
      const note = document.createElement("small");
      note.textContent = product ? "\u20B1" + Number(product.price).toFixed(2) + " / " + (product.unit || "unit") : "This saved item is no longer available";
      row.append(name, controls, note);
      cartItems.append(row);
    });
  }

  function saveCart() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(cart));
    } catch (error) {
      console.warn("Could not save the cart on this device.", error);
    }
    renderCart();
  }

  function addToCart(productId) {
    const product = productCatalog.get(productId);
    if (!product) {
      infoTitle.textContent = "Product unavailable";
      infoCopy.textContent = "This item is not currently listed by an approved vendor.";
      infoDialog.showModal();
      return;
    }
    const existing = cart.find((item) => item.productId === productId);
    if (existing) existing.quantity += 1;
    else cart.push({ productId: productId, name: product.name, quantity: 1 });
    saveCart();
  }

  function openCart() {
    cartDrawer.hidden = false;
    cartBackdrop.hidden = false;
    document.getElementById("close-cart").focus();
    document.body.style.overflow = "hidden";
  }

  function closeCart() {
    cartDrawer.hidden = true;
    cartBackdrop.hidden = true;
    document.body.style.overflow = "";
    document.getElementById("open-cart").focus();
  }

  function filterProducts() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    let matchingCount = 0;
    document.querySelectorAll(".market-inner .product-card").forEach((card) => {
      const matches =
        card.dataset.search.includes(query) &&
        (!activeCategory || card.dataset.category === activeCategory);
      card.hidden = !matches;
      if (matches) matchingCount += 1;
    });
    emptyState.hidden = matchingCount > 0;
  }

  if (mobileSidebar) {
    function closeMobileSidebar(returnFocus = true) {
      mobileSidebar.classList.remove("is-open");
      mobileSidebar.setAttribute("aria-hidden", "true");
      mobileSidebarBackdrop.hidden = true;
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Open navigation menu");
      if (returnFocus) menuToggle.focus();
    }

    menuToggle.setAttribute("aria-controls", mobileSidebar.id);
    menuToggle.addEventListener("click", () => {
      const isOpen = mobileSidebar.classList.contains("is-open");
      if (isOpen) {
        closeMobileSidebar(false);
        return;
      }

      mobileSidebar.classList.add("is-open");
      mobileSidebar.setAttribute("aria-hidden", "false");
      mobileSidebarBackdrop.hidden = false;
      menuToggle.setAttribute("aria-expanded", "true");
      menuToggle.setAttribute("aria-label", "Close navigation menu");
      mobileSidebar.querySelector("a").focus();
    });
    mobileSidebarBackdrop.addEventListener("click", () =>
      closeMobileSidebar(),
    );
    mobileSidebar.addEventListener("click", (event) => {
      const link = event.target.closest("a");
      if (!link) return;
      const navLink = link.closest(".mobile-sidebar-links a");
      if (navLink) {
        mobileSidebar
          .querySelectorAll(".mobile-sidebar-links a")
          .forEach((item) => {
            item.classList.remove("active");
            item.removeAttribute("aria-current");
          });
        navLink.classList.add("active");
        navLink.setAttribute("aria-current", "page");
      }
      closeMobileSidebar();
    });
    mobileSidebar
      .querySelectorAll("[data-sidebar-account-action]")
      .forEach((button) => {
        button.addEventListener("click", () => {
          const action = button.dataset.sidebarAccountAction;
          const accountMenu = document.getElementById("account-dropdown");
          const menuItem = [...accountMenu.querySelectorAll("[data-account-action]")].find(
            (item) => item.dataset.accountAction === action,
          );
          if (menuItem) menuItem.click();
          closeMobileSidebar(false);
        });
      });
    mobileSidebar
      .querySelector("[data-sidebar-cart]")
      .addEventListener("click", () => {
        closeMobileSidebar(false);
        openCart();
      });
    document.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        mobileSidebar.classList.contains("is-open")
      ) {
        closeMobileSidebar();
      }
    });
  } else {
    nav.addEventListener("click", (event) => {
      if (event.target.closest("a") && nav.classList.contains("show")) {
        bootstrap.Collapse.getOrCreateInstance(nav).hide();
      }
    });
    nav.addEventListener("shown.bs.collapse", () => {
      menuToggle.setAttribute("aria-label", "Close navigation menu");
    });
    nav.addEventListener("hidden.bs.collapse", () => {
      menuToggle.setAttribute("aria-label", "Open navigation menu");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && nav.classList.contains("show")) {
        bootstrap.Collapse.getOrCreateInstance(nav).hide();
        menuToggle.focus();
      }
    });
  }

  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    filterProducts();
    document
      .getElementById("price-board")
      .scrollIntoView({ behavior: "smooth" });
  });
  searchInput.addEventListener("input", filterProducts);

  categoryButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const category = button.dataset.category;
      const wasSelected = activeCategory === category;
      activeCategory = wasSelected ? "" : category;
      categoryButtons.forEach((item) =>
        item.setAttribute("aria-pressed", "false"),
      );
      if (activeCategory) button.setAttribute("aria-pressed", "true");
      filterProducts();
    });
  });

  document.getElementById("product-grid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-product-id]");
    if (button) addToCart(button.dataset.productId);
  });
  document.querySelectorAll(".promo-grid [data-product]").forEach((button) => {
    button.addEventListener("click", () => {
      const product = [...productCatalog.values()].find((item) => item.name === button.dataset.product);
      if (product) addToCart(product.id);
      else {
        infoTitle.textContent = "Product unavailable";
        infoCopy.textContent = "This promotional listing is not connected to an active vendor product.";
        infoDialog.showModal();
      }
    });
  });
  cartItems.addEventListener("click", (event) => {
    const button = event.target.closest("[data-cart-action]");
    if (!button) return;
    const item = cart.find((cartItem) => cartItem.productId ? cartItem.productId === button.dataset.productId : cartItem.name === button.dataset.productName);
    if (!item) return;
    if (button.dataset.cartAction === "increase") item.quantity += 1;
    else if (button.dataset.cartAction === "decrease") {
      item.quantity -= 1;
      if (item.quantity <= 0) cart = cart.filter((cartItem) => cartItem !== item);
    } else cart = cart.filter((cartItem) => cartItem !== item);
    saveCart();
  });
  document.getElementById("open-cart").addEventListener("click", openCart);
  document.getElementById("close-cart").addEventListener("click", closeCart);
  cartBackdrop.addEventListener("click", closeCart);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !cartDrawer.hidden) closeCart();
  });

  newsletterForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!newsletterEmail.reportValidity()) return;
    newsletterStatus.textContent =
      "Thanks! Newsletter sign-up is ready for confirmation.";
    newsletterForm.reset();
  });

  document.querySelectorAll("[data-info]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const content = infoContent[link.dataset.info];
      if (!content) return;
      infoTitle.textContent = content[0];
      infoCopy.textContent = content[1];
      infoDialog.showModal();
    });
  });
  document
    .getElementById("close-info")
    .addEventListener("click", () => infoDialog.close());
  const checkoutButton = document.getElementById("checkout-button");
  if (checkoutButton) {
    checkoutButton.addEventListener("click", async () => {
      if (!auth.currentUser) {
        window.location.href = "sign-in.html?source=cart";
        return;
      }
      if (!cart.length) {
        infoTitle.textContent = "Your cart is empty";
        infoCopy.textContent = "Add available products before placing an order.";
        infoDialog.showModal();
        return;
      }
      checkoutButton.disabled = true;
      checkoutButton.textContent = "Placing order...";
      try {
        await httpsCallable(functions, "placeOrder")({ items: cart.map((item) => ({ productId: item.productId, quantity: item.quantity })) });
        cart = [];
        saveCart();
        infoTitle.textContent = "Order placed";
        infoCopy.textContent = "Your order was sent to the relevant vendor. You can follow its progress from your customer account.";
        infoDialog.showModal();
      } catch (error) {
        console.error("Could not place the order.", error);
        infoTitle.textContent = "Order not placed";
        infoCopy.textContent = error.message || "Firebase could not save your order. Please try again.";
        infoDialog.showModal();
      } finally {
        checkoutButton.disabled = false;
        checkoutButton.textContent = "Checkout";
      }
    });
  }

  renderCart();
  function renderStoreProducts(snapshot) {
    productCatalog.clear();
    const grid = document.getElementById("product-grid");
    grid.querySelectorAll(".product-card").forEach((card) => card.remove());
    snapshot.forEach((productDoc) => {
      const product = { id: productDoc.id, ...productDoc.data() };
      if (!product.name || !Number.isFinite(Number(product.price)) || !product.vendorUid) return;
      productCatalog.set(product.id, product);
      const card = document.createElement("article");
      card.className = "product-card";
      const category = String(product.category || "other").toLowerCase();
      card.dataset.category = category.includes("veget") ? "vegetables" : category.includes("fruit") ? "fruits" : category.includes("meat") ? "meat" : category.includes("seafood") || category.includes("fish") ? "seafood" : category.includes("rice") || category.includes("grain") ? "rice" : "other";
      card.dataset.search = (product.name + " " + category + " " + (product.vendorName || "")).toLowerCase();
      const image = document.createElement("img");
      image.className = "product-image";
      image.src = product.imageUrl || "assets/image-48de4eaf9963d04a91873bcb5c8fc71a9adeb1c2.jpg";
      image.alt = product.name;
      image.loading = "lazy";
      const name = document.createElement("h3");
      name.textContent = product.name;
      const unit = document.createElement("p");
      unit.className = "product-unit";
      unit.textContent = product.unit || "unit";
      const bottom = document.createElement("div");
      bottom.className = "product-bottom";
      const price = document.createElement("span");
      price.className = "price";
      price.textContent = "\u20B1" + Number(product.price).toFixed(2);
      const add = document.createElement("button");
      add.className = "cart-add";
      add.type = "button";
      add.dataset.productId = product.id;
      add.textContent = "Add to cart";
      bottom.append(price, add);
      card.append(image, name, unit, bottom);
      grid.insertBefore(card, document.getElementById("empty-state"));
    });
    cart.forEach((item) => {
      if (!item.productId) {
        const matched = [...productCatalog.values()].find((product) => product.name === item.name);
        if (matched) item.productId = matched.id;
      }
    });
    emptyState.textContent = "No approved vendor products are available yet.";
    filterProducts();
    renderCart();
  }
  document.querySelectorAll("#product-grid .product-card").forEach((card) => card.remove());
  onSnapshot(query(collection(db, "products"), where("status", "==", "active")), renderStoreProducts, (error) => {
    console.error("Could not load active products from Firebase.", error);
    emptyState.textContent = "Products could not be loaded. Please try again later.";
    emptyState.hidden = false;
  });
})();

//Sign-up form Page
/* =============================== */

(() => {
  const loginTab = document.getElementById("login-tab");
  if (!loginTab) return;

  const signupTab = document.getElementById("signup-tab");
  const signInOnly = new URLSearchParams(window.location.search).get("source") === "cart";
  if (signInOnly) {
    signupTab.hidden = true;
    document.getElementById("signup-prompt").hidden = true;
  }
  const loginForm = document.getElementById("login-form");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const confirmPasswordInput = document.getElementById("confirm-password");
  const fullNameInput = document.getElementById("full-name");
  const accountRole = document.getElementById("account-role");
  const roleField = document.getElementById("account-role-field");
  const vendorFields = document.getElementById("vendor-fields");
  const documentInput = document.getElementById("vendor-documents");
  const formMessage = document.getElementById("form-message");
  const formMessageText = document.getElementById("form-message-text");
  const signupLoginButton = document.getElementById("signup-login-button");
  const submitButton = document.getElementById("submit-button");
  const navigation = document.getElementById("primary-nav");
  const menuToggle = document.getElementById("menu-toggle");
  const cartDrawer = document.getElementById("cart-drawer");
  const signInSplash = document.getElementById("signin-splash");
  const signInSplashMessage = document.getElementById("signin-splash-message");
  let accountMode = "login";
  passwordInput.minLength = 0;

  if (signInSplash) window.setTimeout(() => signInSplash.classList.add("is-hidden"), 1100);

  function showMessage(text, success = false) {
    formMessageText.textContent = text;
    formMessage.classList.toggle("is-success", success);
    formMessage.querySelector("strong").textContent = success ? "Success" : "Please check your details";
    signupLoginButton.hidden = true;
    formMessage.hidden = false;
  }

  function firebaseMessage(error) {
    const messages = {
      "auth/email-already-in-use": "An account with this email already exists. Please log in.",
      "auth/invalid-credential": "Incorrect email or password. Please try again.",
      "auth/invalid-email": "Enter a valid email address.",
      "auth/weak-password": "Choose a password with at least 8 characters.",
      "auth/popup-closed-by-user": "The sign-in window was closed before authentication finished. Try again if you still want to sign in.",
      "auth/account-exists-with-different-credential": "This email already has an account using another sign-in method. Sign in with that method instead.",
      "auth/popup-blocked": "Your browser blocked the sign-in popup. Allow popups for this site and try again.",
      "auth/unauthorized-domain": "This website domain is not authorized in Firebase Authentication settings.",
      "auth/operation-not-allowed": "This sign-in provider is not enabled in Firebase Authentication settings.",
      "auth/network-request-failed": "The sign-in request could not reach Firebase. Check your connection and try again.",
      "auth/configuration-not-found": "Firebase Authentication is not enabled or configured for this project.",
      "permission-denied": "Firebase denied this action. Check the deployed Firestore or Storage rules."
    };
    return messages[error.code] || "Firebase could not complete the request. Please try again.";
  }

  function finishLogin(role, name) {
    try {
      sessionStorage.setItem("sb-epalengke-auth-email", auth.currentUser.email || "");
      sessionStorage.setItem("sb-epalengke-auth-role", role);
    } catch (error) {
      console.error("Could not save the sign-in session.", error);
      showMessage("Your account is signed in, but this browser could not save the dashboard session.");
      return;
    }
    showMessage("Welcome, " + name + ". Opening your account?", true);
    submitButton.disabled = true;
    if (signInSplash) {
      signInSplashMessage.textContent = "Welcome, " + name + "!";
      signInSplash.classList.remove("is-hidden");
    }
    const destination = role === "admin" ? "admin-home.html" : role === "vendor" ? "vendor-home.html" : "login-home.html";
    window.setTimeout(() => window.location.replace(destination), 700);
  }

  async function finishForUser(user, profile = null) {
    const marketplaceProfile = profile || await loadUserProfile(user);
    const role = normalizedRole(marketplaceProfile.role);
    const name = marketplaceProfile.name || user.displayName || user.email?.split("@")[0] || "there";
    if (role === "vendor") {
      if (normalizedRole(marketplaceProfile.status) !== "approved") {
        showMessage(normalizedRole(marketplaceProfile.status) === "rejected" ? "Your vendor application was not approved. Contact the administrator for details." : "Your vendor application is awaiting admin review. We will notify you when it is decided.");
        return;
      }
      finishLogin("vendor", name);
      return;
    }
    if (role === "admin") { finishLogin("admin", name); return; }
    if (role !== "customer" || normalizedRole(marketplaceProfile.status) !== "active") throw new Error("This account does not have permission to access the customer site.");
    finishLogin("customer", name);
  }

  function setAccountMode(mode) {
    if (signInOnly) mode = "login";
    accountMode = mode;
    const signingUp = mode === "signup";
    loginTab.setAttribute("aria-selected", String(!signingUp));
    signupTab.setAttribute("aria-selected", String(signingUp));
    loginTab.tabIndex = signingUp ? -1 : 0;
    signupTab.tabIndex = signingUp ? 0 : -1;
    document.getElementById("login-panel").setAttribute("aria-labelledby", signingUp ? "signup-tab" : "login-tab");
    document.getElementById("welcome-title").textContent = signingUp ? "Create your account" : "Welcome back";
    document.getElementById("welcome-copy").textContent = signingUp ? "Sign up to shop or apply to sell on SB ePalengke." : "Log in to your account to save favorites, track orders, and checkout faster.";
    document.getElementById("name-field").hidden = !signingUp;
    document.getElementById("confirm-field").hidden = !signingUp;
    roleField.hidden = !signingUp;
    vendorFields.hidden = !signingUp || accountRole.value !== "vendor";
    vendorFields.querySelectorAll("input, select").forEach((input) => {
      input.disabled = !signingUp || accountRole.value !== "vendor";
      input.required = signingUp && accountRole.value === "vendor";
    });
    document.getElementById("form-options").hidden = signingUp;
    document.getElementById("forgot-link").hidden = signingUp;
    fullNameInput.required = signingUp;
    confirmPasswordInput.required = signingUp;
    passwordInput.minLength = signingUp ? 8 : 0;
    passwordInput.autocomplete = signingUp ? "new-password" : "current-password";
    submitButton.textContent = signingUp ? "Sign Up" : "Login";
    submitButton.disabled = false;
    document.getElementById("social-divider").textContent = signingUp ? "or Sign Up with" : "or Login with";
    document.getElementById("signup-copy").textContent = signingUp ? "Already have an account?" : "Don't have an account?";
    document.querySelector("[data-switch-tab]").textContent = signingUp ? "Login" : "Sign Up";
    document.querySelector("[data-switch-tab]").dataset.switchTab = signingUp ? "login" : "signup";
    formMessage.hidden = true;
    formMessage.classList.remove("is-success");
    signupLoginButton.hidden = true;
    loginForm.reset();
    accountRole.value = "customer";
    vendorFields.hidden = true;
    vendorFields.querySelectorAll("input, select").forEach((input) => { input.disabled = true; input.required = false; });
    passwordInput.type = "password";
    document.querySelector(".password-toggle").setAttribute("aria-pressed", "false");
    document.querySelector(".password-toggle").setAttribute("aria-label", "Show password");
  }

  function syncVendorFields() {
    const visible = accountMode === "signup" && accountRole.value === "vendor";
    vendorFields.hidden = !visible;
    vendorFields.querySelectorAll("input, select").forEach((input) => {
      input.disabled = !visible;
      input.required = visible;
    });
  }

  loginTab.addEventListener("click", () => setAccountMode("login"));
  signupTab.addEventListener("click", () => setAccountMode("signup"));
  accountRole.addEventListener("change", syncVendorFields);
  document.getElementById("signup-prompt").addEventListener("click", (event) => {
    const button = event.target.closest("[data-switch-tab]");
    if (button) setAccountMode(button.dataset.switchTab);
  });
  signupLoginButton.addEventListener("click", () => {
    const email = emailInput.value.trim().toLowerCase();
    setAccountMode("login");
    emailInput.value = email;
    passwordInput.focus();
  });
  document.querySelector(".password-toggle").addEventListener("click", (event) => {
    const button = event.currentTarget;
    const visible = passwordInput.type === "password";
    passwordInput.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    formMessage.hidden = true;
    emailInput.value = emailInput.value.trim();
    fullNameInput.value = fullNameInput.value.trim();
    if (!loginForm.reportValidity()) {
      showMessage("Please complete all required fields with valid information.");
      return;
    }
    if (accountMode === "signup" && passwordInput.value !== confirmPasswordInput.value) {
      confirmPasswordInput.setCustomValidity("Passwords do not match.");
      confirmPasswordInput.reportValidity();
      showMessage("Passwords do not match. Please check and try again.");
      return;
    }
    confirmPasswordInput.setCustomValidity("");
    submitButton.disabled = true;
    submitButton.textContent = accountMode === "signup" ? "Creating account..." : "Checking...";
    try {
      const email = emailInput.value.toLowerCase();
      if (accountMode === "signup") {
        const vendor = normalizedRole(accountRole.value) === "vendor";
        const files = Array.from(documentInput.files || []);
        if (vendor && (files.length < 1 || files.length > 5)) throw new Error("Upload 1 to 5 supporting documents.");
        if (vendor && files.some((file) => file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type))) throw new Error("Documents must be PDF, JPG, or PNG files under 10 MB each.");
        const credential = await createUserWithEmailAndPassword(auth, email, passwordInput.value);
        const user = credential.user;
        try {
          await updateProfile(user, { displayName: fullNameInput.value });
          const profile = {
            uid: user.uid,
            email: email,
            name: fullNameInput.value,
            role: vendor ? "vendor" : "customer",
            status: vendor ? "pending" : "active",
            createdAt: serverTimestamp()
          };
          if (vendor) {
            const uploaded = [];
            for (const file of files) {
              const filePath = "vendor-documents/" + user.uid + "/" + Date.now() + "-" + file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
              await uploadBytes(ref(storage, filePath), file, { contentType: file.type });
              uploaded.push({ name: file.name, path: filePath, contentType: file.type });
            }
            await setDoc(doc(db, "users", user.uid), profile);
            await setDoc(doc(db, "vendorApplications", user.uid), {
              vendorUid: user.uid,
              name: fullNameInput.value,
              email: email,
              businessName: document.getElementById("business-name").value.trim(),
              category: document.getElementById("business-category").value,
              phone: document.getElementById("vendor-phone").value.trim(),
              address: document.getElementById("business-address").value.trim(),
              documents: uploaded,
              status: "pending",
              createdAt: serverTimestamp()
            });
            await signOut(auth);
            showMessage("Your vendor application and documents were submitted. The admin will review them and notify you of the decision.", true);
            submitButton.disabled = false;
            submitButton.textContent = "Sign Up";
            return;
          }
          await setDoc(doc(db, "users", user.uid), profile);
        } catch (error) {
          try { await deleteUser(user); } catch (cleanupError) { console.error("Could not remove the incomplete account after registration failed.", cleanupError); }
          throw error;
        }
        finishLogin("customer", fullNameInput.value);
        return;
      }
      const credential = await signInWithEmailAndPassword(auth, email, passwordInput.value);
      await finishForUser(credential.user);
      if (!formMessage.hidden) {
        submitButton.disabled = false;
        submitButton.textContent = "Login";
      }
    } catch (error) {
      console.error("Authentication request failed.", error);
      submitButton.disabled = false;
      submitButton.textContent = accountMode === "signup" ? "Sign Up" : "Login";
      showMessage(error.message && !error.code ? error.message : firebaseMessage(error));
    }
  });

  document.getElementById("forgot-link").addEventListener("click", async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    if (!email || !emailInput.reportValidity()) {
      showMessage("Enter your email address to request a password reset.");
      emailInput.focus();
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      showMessage("Password reset instructions were sent to your registered email.", true);
    } catch (error) {
      showMessage(firebaseMessage(error));
    }
  });

  document.querySelectorAll("[data-provider]").forEach((button) => {
    button.addEventListener("click", async () => {
      const Provider = button.dataset.provider === "Google" ? GoogleAuthProvider : FacebookAuthProvider;
      const vendorSignup = accountMode === "signup" && normalizedRole(accountRole.value) === "vendor";
      let vendorDetails = null;
      if (vendorSignup) {
        if (!fullNameInput.reportValidity()) return;
        for (const field of vendorFields.querySelectorAll("input[required], select[required]")) {
          if (!field.reportValidity()) return;
        }
        const files = Array.from(documentInput.files || []);
        if (files.length < 1 || files.length > 5) { showMessage("Upload 1 to 5 supporting documents."); return; }
        if (files.some((file) => file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type))) {
          showMessage("Documents must be PDF, JPG, or PNG files under 10 MB each.");
          return;
        }
        vendorDetails = {
          name: fullNameInput.value.trim(),
          businessName: document.getElementById("business-name").value.trim(),
          category: document.getElementById("business-category").value,
          phone: document.getElementById("vendor-phone").value.trim(),
          address: document.getElementById("business-address").value.trim(),
          files: files,
        };
      }
      formMessage.hidden = true;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try {
        const provider = new Provider();
        if (Provider === FacebookAuthProvider) provider.addScope("email");
        const credential = await signInWithPopup(auth, provider);
        const profile = await loadUserProfile(credential.user, {
          requestedRole: vendorSignup ? "vendor" : "customer",
          vendorDetails: vendorDetails,
        });
        if (vendorSignup && normalizedRole(profile.role) !== "vendor") {
          await signOut(auth);
          showMessage("This sign-in account already has a different marketplace role. Use a separate account to apply as a vendor.");
          return;
        }
        await finishForUser(credential.user, profile);
      } catch (error) {
        console.error("Social sign-in failed.", error);
        showMessage(firebaseMessage(error));
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    });
  });

  navigation.addEventListener("click", (event) => {
    if (event.target.closest("a") && navigation.classList.contains("show")) bootstrap.Collapse.getOrCreateInstance(navigation).hide();
  });
  navigation.addEventListener("shown.bs.collapse", () => menuToggle.setAttribute("aria-label", "Close navigation menu"));
  navigation.addEventListener("hidden.bs.collapse", () => menuToggle.setAttribute("aria-label", "Open navigation menu"));

  function renderCart() {
    const cartItems = document.getElementById("cart-items");
    if (!cartItems) return;
    cartItems.replaceChildren();
    let savedItems = [];
    try {
      const saved = JSON.parse(localStorage.getItem("sb-epalengke-cart") || "[]");
      if (Array.isArray(saved)) savedItems = saved;
    } catch (error) { console.warn("Could not restore the saved cart.", error); }
    savedItems.filter((item) => item && typeof item.name === "string" && Number.isInteger(item.quantity) && item.quantity > 0).forEach((item) => {
      const row = document.createElement("div");
      row.className = "cart-row";
      row.textContent = item.name + " \u00D7 " + item.quantity;
      cartItems.append(row);
    });
    if (!cartItems.childElementCount) {
      const empty = document.createElement("p");
      empty.className = "cart-empty";
      empty.textContent = "Your cart is empty. Browse the market to find something fresh.";
      cartItems.append(empty);
    }
  }
  if (document.getElementById("open-cart")) document.getElementById("open-cart").addEventListener("click", () => {
    renderCart();
    cartDrawer.hidden = false;
    document.getElementById("close-cart").focus();
    document.body.style.overflow = "hidden";
  });
  if (document.getElementById("close-cart")) document.getElementById("close-cart").addEventListener("click", () => {
    cartDrawer.hidden = true;
    document.body.style.overflow = "";
    document.getElementById("open-cart").focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && cartDrawer && !cartDrawer.hidden) {
      cartDrawer.hidden = true;
      document.body.style.overflow = "";
      document.getElementById("open-cart").focus();
    }
    if (event.key === "Escape" && navigation.classList.contains("show")) {
      bootstrap.Collapse.getOrCreateInstance(navigation).hide();
      menuToggle.focus();
    }
  });
})();

//Admin Dashboard Page
/* =============================== */

(() => {
  if (!document.getElementById("admin-toast")) return;

  const toast = bootstrap.Toast.getOrCreateInstance(document.getElementById("admin-toast"), { delay: 3200 });
  function showToast(message) {
    document.getElementById("toast-message").textContent = message;
    toast.show();
  }
  function textCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value == null ? "\u2014" : String(value);
    row.append(cell);
    return cell;
  }
  function emptyRow(tbody, columns, message) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    cell.className = "empty-row";
    cell.textContent = message;
    row.append(cell);
    tbody.append(row);
  }
  function money(amount) {
    return "\u20B1" + Number(amount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function dateText(value) {
    const date = value && typeof value.toDate === "function" ? value.toDate() : value instanceof Date ? value : null;
    return date ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short" }).format(date) : "\u2014";
  }
  function statusBadge(value) {
    const span = document.createElement("span");
    const normalized = String(value || "pending").toLowerCase();
    span.className = "status " + (normalized === "approved" || normalized === "active" || normalized === "completed" || normalized === "successful" ? "approved" : normalized === "rejected" || normalized === "cancelled" ? "rejected" : normalized === "preparing" ? "processing" : "pending");
    span.textContent = normalized.charAt(0).toUpperCase() + normalized.slice(1);
    return span;
  }
  function initials(value) {
    return String(value || "?").trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
  }
  function accountCell(row, name, email) {
    const cell = document.createElement("td");
    const wrapper = document.createElement("div");
    wrapper.className = "person-cell";
    const avatar = document.createElement("span");
    avatar.className = "mini-avatar";
    avatar.textContent = initials(name);
    const text = document.createElement("span");
    const strong = document.createElement("strong");
    strong.textContent = name || "Account";
    const small = document.createElement("small");
    small.textContent = email || "";
    text.append(strong, small);
    wrapper.append(avatar, text);
    cell.append(wrapper);
    row.append(cell);
  }
  function safeSnapshotData(snapshot) {
    return snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
  }

  document.getElementById("current-date").textContent = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date());
  const sidebar = document.getElementById("admin-sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  function closeSidebar() {
    sidebar.classList.remove("is-open");
    backdrop.classList.remove("is-visible");
    document.getElementById("menu-toggle").setAttribute("aria-expanded", "false");
  }
  document.getElementById("menu-toggle").addEventListener("click", () => {
    const open = sidebar.classList.toggle("is-open");
    backdrop.classList.toggle("is-visible", open);
    document.getElementById("menu-toggle").setAttribute("aria-expanded", String(open));
  });
  backdrop.addEventListener("click", closeSidebar);
  document.querySelectorAll(".side-link").forEach((link) => link.addEventListener("click", () => {
    document.querySelectorAll(".side-link").forEach((item) => item.classList.remove("active"));
    link.classList.add("active");
    closeSidebar();
  }));

  let applications = [];
  let users = [];
  let orders = [];
  let products = [];
  const pendingCount = document.getElementById("pending-vendor-count");
  const appBody = document.querySelector("#vendor-table tbody");
  const customerBody = document.querySelector("#customers-table tbody");
  const orderBody = document.querySelector("#orders-table tbody");
  const productBody = document.getElementById("products-body");

  function renderStats() {
    const vendors = users.filter((user) => normalizedRole(user.role) === "vendor" && normalizedRole(user.status) === "approved").length;
    const customers = users.filter((user) => normalizedRole(user.role) === "customer" && normalizedRole(user.status) === "active").length;
    const pending = applications.filter((app) => app.status === "pending").length;
    const today = new Date();
    const todayOrders = orders.filter((order) => {
      const created = order.createdAt && typeof order.createdAt.toDate === "function" ? order.createdAt.toDate() : null;
      return created && created.toDateString() === today.toDateString();
    });
    const completedToday = todayOrders.filter((order) => isCompletedOrderStatus(order.status));
    const sales = completedToday.reduce((sum, order) => sum + Number(order.total || 0), 0);
    document.getElementById("approved-vendor-count").textContent = String(vendors);
    pendingCount.textContent = String(pending);
    document.getElementById("sidebar-pending").textContent = String(pending);
    document.getElementById("sidebar-pending").hidden = pending === 0;
    document.getElementById("attention-vendors").textContent = String(pending);
    document.getElementById("notification-count").textContent = String(pending) + " new";
    document.getElementById("notification-vendors").textContent = String(pending) + " vendor applications need review";
    document.querySelector("#overview .stat-card:nth-child(3) .stat-value").textContent = String(customers);
    document.querySelector("#overview .stat-card:nth-child(4) .stat-value").textContent = String(todayOrders.length);
    document.querySelector("#overview .stat-card:nth-child(5) .stat-value").textContent = money(sales);
    document.getElementById("active-product-count").textContent = String(products.filter((product) => product.status === "active").length);
    document.querySelector(".sales-summary strong").textContent = money(orders.filter((order) => isCompletedOrderStatus(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0));
    document.querySelector(".sales-summary span").textContent = "Completed orders";
    document.querySelector(".quick-item[href='#orders'] .quick-number").textContent = String(orders.filter((order) => order.status === "pending" || order.status === "preparing").length);
    const sevenDayStart = new Date();
    sevenDayStart.setDate(sevenDayStart.getDate() - 6);
    sevenDayStart.setHours(0, 0, 0, 0);
    const completedSevenDays = orders.filter((order) => isCompletedOrderStatus(order.status) && order.createdAt && typeof order.createdAt.toDate === "function" && order.createdAt.toDate() >= sevenDayStart);
    const sevenDaySales = completedSevenDays.reduce((sum, order) => sum + Number(order.total || 0), 0);
    document.querySelector(".sales-summary strong").textContent = money(sevenDaySales);
    document.querySelector(".sales-summary span").textContent = "Completed sales - last 7 days";
    const daily = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(sevenDayStart);
      day.setDate(sevenDayStart.getDate() + index);
      const total = completedSevenDays.reduce((sum, order) => {
        const created = order.createdAt.toDate();
        return created.toDateString() === day.toDateString() ? sum + Number(order.total || 0) : sum;
      }, 0);
      return { day: day, total: total };
    });
    const maximum = Math.max(1, ...daily.map((item) => item.total));
    document.querySelectorAll(".sales-chart .chart-column").forEach((column, index) => {
      column.classList.toggle("today", index === 6);
      column.querySelector(".chart-bar").style.height = Math.max(4, daily[index].total / maximum * 100) + "%";
    });
    document.querySelectorAll(".chart-labels span").forEach((label, index) => {
      label.textContent = new Intl.DateTimeFormat("en", { weekday: "short" }).format(daily[index].day);
    });
    const waiting = orders.filter((order) => order.status === "pending" || order.status === "preparing").length;
    document.querySelector(".quick-item[href='#orders'] .quick-number").textContent = String(waiting);
    const notificationOrders = document.getElementById("notification-orders");
    if (notificationOrders) notificationOrders.textContent = String(waiting) + " open orders";
    document.querySelector(".quick-item[href='#products'] .quick-number").textContent = String(products.filter((product) => product.status === "active" && Number(product.stock) <= 3).length);
    document.querySelector(".stat-card:nth-child(1) .stat-note").textContent = "Approved vendor accounts";
    document.querySelector(".stat-card:nth-child(2) .stat-note").textContent = "Awaiting your review";
    document.querySelector(".stat-card:nth-child(3) .stat-note").textContent = "Customer accounts";
    document.querySelector(".stat-card:nth-child(4) .stat-note").textContent = "Orders placed today";
    document.querySelector(".stat-card:nth-child(5) .stat-note").textContent = "From completed orders today";
    document.querySelector(".stat-card:nth-child(6) .stat-note").textContent = "Across approved vendors";
    renderReport();
  }

  function renderActivity() {
    const list = document.querySelector(".activity-list");
    const entries = [];
    applications.forEach((application) => entries.push({ date: application.createdAt, icon: "bi-person-plus", text: (application.name || "A vendor") + " submitted an application for " + (application.businessName || "a shop") + ".", label: "Vendor application" }));
    orders.forEach((order) => entries.push({ date: order.createdAt, icon: "bi-bag-check", text: "Order " + order.id.slice(-8).toUpperCase() + " was placed by " + (order.customerName || "a customer") + ".", label: "Order - " + (order.status || "pending") }));
    entries.sort((a, b) => (b.date && b.date.seconds || 0) - (a.date && a.date.seconds || 0));
    list.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "text-secondary mb-0";
      empty.textContent = "Platform activity will appear as customers and vendors join.";
      list.append(empty);
      return;
    }
    entries.slice(0, 8).forEach((entry) => {
      const item = document.createElement("div");
      item.className = "activity-item";
      const icon = document.createElement("span");
      icon.className = "activity-bullet";
      const glyph = document.createElement("i");
      glyph.className = "bi " + entry.icon;
      icon.append(glyph);
      const content = document.createElement("div");
      const paragraph = document.createElement("p");
      paragraph.textContent = entry.text;
      const small = document.createElement("small");
      small.textContent = dateText(entry.date) + " - " + entry.label;
      content.append(paragraph, small);
      item.append(icon, content);
      list.append(item);
    });
  }

  function renderApplications() {
    appBody.replaceChildren();
    if (!applications.length) return emptyRow(appBody, 6, "No vendor applications yet.");
    applications.sort((a, b) => (b.createdAt && b.createdAt.seconds || 0) - (a.createdAt && a.createdAt.seconds || 0)).forEach((application) => {
      const row = document.createElement("tr");
      row.dataset.vendorRow = "";
      accountCell(row, application.name, application.email);
      textCell(row, application.businessName);
      textCell(row, application.category);
      textCell(row, dateText(application.createdAt));
      const state = document.createElement("td");
      state.append(statusBadge(application.status));
      row.append(state);
      const actionCell = document.createElement("td");
      if (application.status === "pending") {
        const actions = document.createElement("div");
        actions.className = "d-flex gap-1";
        ["approve", "reject"].forEach((action) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "btn-admin " + (action === "approve" ? "btn-approve" : "btn-reject");
          button.dataset.vendorAction = action;
          button.dataset.vendorUid = application.vendorUid;
          button.textContent = action === "approve" ? "Approve" : "Reject";
          actions.append(button);
        });
        actionCell.append(actions);
      } else {
        actionCell.textContent = "Reviewed";
      }
      if (Array.isArray(application.documents)) {
        application.documents.forEach((file) => {
          const link = document.createElement("a");
          link.href = "#";
          link.className = "d-block small";
          link.textContent = "View " + file.name;
          link.addEventListener("click", async (event) => {
            event.preventDefault();
            try { window.open(await getDownloadURL(ref(storage, file.path)), "_blank", "noopener"); }
            catch (error) { console.error("Could not load vendor document.", error); showToast("Could not open this document. Check Storage rules."); }
          });
          actionCell.append(link);
        });
      }
      row.append(actionCell);
      appBody.append(row);
    });
  }

  function renderCustomers() {
    customerBody.replaceChildren();
    const customers = users.filter((user) => normalizedRole(user.role) === "customer");
    if (!customers.length) return emptyRow(customerBody, 6, "No customer registrations yet.");
    customers.forEach((user) => {
      const row = document.createElement("tr");
      accountCell(row, user.name, "Customer ID: " + user.uid);
      textCell(row, user.email);
      textCell(row, dateText(user.createdAt));
      const customerOrders = orders.filter((order) => order.customerUid === user.uid);
      textCell(row, customerOrders.length);
      textCell(row, money(customerOrders.filter((order) => isCompletedOrderStatus(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0)));
      const state = document.createElement("td");
      state.append(statusBadge(user.status));
      row.append(state);
      customerBody.append(row);
    });
  }

  function renderOrders() {
    orderBody.replaceChildren();
    if (!orders.length) return emptyRow(orderBody, 7, "No orders have been placed.");
    orders.slice().sort((a, b) => (b.createdAt && b.createdAt.seconds || 0) - (a.createdAt && a.createdAt.seconds || 0)).forEach((order) => {
      const row = document.createElement("tr");
      textCell(row, "#" + order.id.slice(-8).toUpperCase());
      textCell(row, order.customerName || order.customerEmail || "Customer");
      textCell(row, (order.items || []).map((item) => item.name + " \u00D7 " + item.quantity).join(", "));
      textCell(row, order.paymentMethod || "\u2014");
      textCell(row, money(order.total));
      textCell(row, dateText(order.createdAt));
      const state = document.createElement("td");
      state.append(statusBadge(order.status));
      row.append(state);
      orderBody.append(row);
    });
  }

  function renderProducts() {
    productBody.replaceChildren();
    if (!products.length) return emptyRow(productBody, 7, "No vendor products have been submitted.");
    products.forEach((product) => {
      const row = document.createElement("tr");
      row.dataset.productId = product.id;
      row.dataset.productStatus = product.status;
      const productCell = document.createElement("td");
      const strong = document.createElement("strong");
      strong.textContent = product.name;
      productCell.append(strong);
      row.append(productCell);
      textCell(row, product.category);
      textCell(row, product.vendorName || product.vendorUid);
      textCell(row, money(product.price) + " / " + (product.unit || "unit"));
      textCell(row, product.stock);
      const state = document.createElement("td");
      state.append(statusBadge(product.status));
      row.append(state);
      const actions = document.createElement("td");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "btn-admin";
      toggle.dataset.productAction = "toggle";
      toggle.textContent = product.status === "active" ? "Disable" : "Enable";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn-admin btn-reject ms-1";
      remove.dataset.productAction = "remove";
      remove.textContent = "Remove";
      actions.append(toggle, remove);
      row.append(actions);
      productBody.append(row);
    });
  }

  function renderReport() {
    const period = document.getElementById("report-period").value;
    const now = new Date();
    const start = new Date(now);
    if (period === "Today") start.setHours(0, 0, 0, 0);
    else if (period === "Last 7 days") start.setDate(now.getDate() - 6);
    else start.setDate(1);
    const periodOrders = orders.filter((order) => {
      const created = order.createdAt && typeof order.createdAt.toDate === "function" ? order.createdAt.toDate() : null;
      return created && created >= start && created <= now;
    });
    const completed = periodOrders.filter((order) => isCompletedOrderStatus(order.status));
    const total = completed.reduce((sum, order) => sum + Number(order.total || 0), 0);
    const cells = document.querySelectorAll("#report-table tbody td");
    cells[0].textContent = period;
    cells[1].textContent = String(periodOrders.length);
    cells[2].textContent = money(total);
    cells[3].textContent = money(0);
    cells[4].textContent = money(total);
    cells[5].textContent = String(completed.length) + " completed";
  }

  document.getElementById("vendor-table").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-vendor-action]");
    if (!button) return;
    const uid = button.dataset.vendorUid;
    const application = applications.find((item) => item.vendorUid === uid);
    if (!application) return;
    button.disabled = true;
    const status = button.dataset.vendorAction === "approve" ? "approved" : "rejected";
    try {
      const reviewBatch = writeBatch(db);
      reviewBatch.update(doc(db, "vendorApplications", uid), { status: status, reviewedAt: serverTimestamp() });
      reviewBatch.set(doc(db, "users", uid), { uid: uid, email: application.email, name: application.name, role: "vendor", status: status, businessName: application.businessName || "", updatedAt: serverTimestamp() }, { merge: true });
      await reviewBatch.commit();
      showToast(application.businessName + " was " + status + ". Email will be sent if Cloud Functions and the email extension are configured.");
    } catch (error) {
      console.error("Could not review vendor application.", error);
      showToast("Application update failed. Check admin claim, Firestore rules, and email extension setup.");
      button.disabled = false;
    }
  });

  document.querySelectorAll("[data-filter-table]").forEach((input) => input.addEventListener("input", () => {
    const table = document.getElementById(input.dataset.filterTable);
    const term = input.value.trim().toLowerCase();
    table.querySelectorAll("tbody tr").forEach((row) => row.hidden = !row.textContent.toLowerCase().includes(term));
  }));
  document.getElementById("global-search").addEventListener("input", (event) => {
    const term = event.target.value.trim().toLowerCase();
    ["vendor-table", "orders-table", "products-table", "customers-table"].forEach((id) => document.querySelectorAll("#" + id + " tbody tr").forEach((row) => row.hidden = !row.textContent.toLowerCase().includes(term)));
  });
  document.getElementById("order-status-filter").addEventListener("change", (event) => {
    const selected = event.target.value.toLowerCase();
    document.querySelectorAll("#orders-table tbody tr").forEach((row) => row.hidden = selected !== "" && !row.textContent.toLowerCase().includes(selected));
  });
  document.getElementById("products-table").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-product-action]");
    if (!button) return;
    const row = button.closest("[data-product-id]");
    const product = products.find((item) => item.id === row.dataset.productId);
    if (!product) return;
    button.disabled = true;
    try {
      if (button.dataset.productAction === "remove") await deleteDoc(doc(db, "products", product.id));
      else await updateDoc(doc(db, "products", product.id), { status: product.status === "active" ? "disabled" : "active", updatedAt: serverTimestamp() });
      showToast("Product moderation saved.");
    } catch (error) {
      console.error("Could not update product.", error);
      showToast("Product update failed. Check the Firebase connection and rules.");
      button.disabled = false;
    }
  });
  const categoryList = document.getElementById("category-list");
  document.getElementById("category-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = document.getElementById("new-category");
    const name = input.value.trim();
    if (!name) return;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!id) { showToast("Enter a valid category name."); return; }
    try {
      await setDoc(doc(db, "categories", id), { name: name, createdAt: serverTimestamp() });
      input.value = "";
      showToast(name + " category saved.");
    } catch (error) { console.error("Could not save product category.", error); showToast("Category save failed. Check admin permissions."); }
  });
  categoryList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove-category]");
    if (!button) return;
    const chip = button.closest(".category-chip");
    const id = chip.dataset.categoryId;
    try { await deleteDoc(doc(db, "categories", id)); showToast("Category removed."); }
    catch (error) { console.error("Could not remove product category.", error); showToast("Category removal failed. Check admin permissions."); }
  });
  onSnapshot(collection(db, "categories"), (snapshot) => {
    categoryList.replaceChildren();
    if (snapshot.empty) {
      const empty = document.createElement("span");
      empty.className = "text-secondary small";
      empty.textContent = "No categories configured.";
      categoryList.append(empty);
    }
    snapshot.docs.forEach((category) => {
      const chip = document.createElement("span");
      chip.className = "category-chip";
      chip.dataset.categoryId = category.id;
      chip.append(document.createTextNode(category.data().name + " "));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.dataset.removeCategory = "";
      remove.setAttribute("aria-label", "Remove " + category.data().name + " category");
      remove.innerHTML = '<i class="bi bi-x"></i>';
      chip.append(remove);
      categoryList.append(chip);
    });
    const vendorSelect = document.getElementById("product-category");
    if (vendorSelect) updateCategoryOptions(vendorSelect, snapshot.docs.map((category) => category.data().name));
  }, (error) => { console.error("Could not load product categories.", error); showToast("Categories could not be loaded."); });
  function updateCategoryOptions(select, names) {
    const previous = select.value;
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose";
    select.append(placeholder);
    names.forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      select.append(option);
    });
    if (names.includes(previous)) select.value = previous;
  }

  document.getElementById("report-period").addEventListener("change", renderReport);
  document.getElementById("export-report").addEventListener("click", () => {
    const rows = [...document.querySelectorAll("#report-table tr")].map((row) => [...row.cells].map((cell) => "\"" + cell.textContent.trim().replace(/\"/g, "\"\"") + "\"").join(","));
    const url = URL.createObjectURL(new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "sb-epalengke-sales.csv";
    link.click();
    URL.revokeObjectURL(url);
  });
  document.getElementById("account-options").addEventListener("click", async () => {
    try { await signOut(auth); sessionStorage.removeItem("sb-epalengke-auth-email"); sessionStorage.removeItem("sb-epalengke-auth-role"); window.location.replace("sign-in.html"); }
    catch (error) { console.error("Could not sign out.", error); showToast("Sign out failed. Please try again."); }
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.replace("sign-in.html?source=admin"); return; }
    try {
      const profile = await loadUserProfile(user);
      if (normalizedRole(profile.role) !== "admin") { window.location.replace("sign-in.html?source=admin"); return; }
      document.documentElement.classList.remove("admin-session-pending");
      const existingCategories = await getDocs(collection(db, "categories"));
      if (existingCategories.empty) {
        const categorySeedBatch = writeBatch(db);
        ["Vegetables", "Fruits", "Meat & Poultry", "Seafood", "Rice & Grains", "Groceries"].forEach((name) => {
          const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          categorySeedBatch.set(doc(db, "categories", id), { name: name, createdAt: serverTimestamp() });
        });
        await categorySeedBatch.commit();
      }
      onSnapshot(collection(db, "vendorApplications"), (snapshot) => { applications = safeSnapshotData(snapshot); renderApplications(); renderActivity(); renderStats(); }, (error) => { console.error("Could not load vendor applications.", error); showToast("Vendor applications could not be loaded."); });
      onSnapshot(collection(db, "users"), (snapshot) => { users = safeSnapshotData(snapshot); renderCustomers(); renderStats(); }, (error) => { console.error("Could not load accounts.", error); showToast("Account records could not be loaded."); });
      onSnapshot(collection(db, "orders"), (snapshot) => { orders = safeSnapshotData(snapshot); renderOrders(); renderCustomers(); renderActivity(); renderStats(); }, (error) => { console.error("Could not load orders.", error); showToast("Order records could not be loaded."); });
      onSnapshot(collection(db, "products"), (snapshot) => { products = safeSnapshotData(snapshot); renderProducts(); renderStats(); }, (error) => { console.error("Could not load products.", error); showToast("Product records could not be loaded."); });
    } catch (error) {
      console.error("Could not verify the administrator role.", error);
      window.location.replace("sign-in.html?source=admin");
    }
  });
})();

//Vendor Dashboard Page
/* =============================== */

(() => {
  const root = document.getElementById("vendor-dashboard");
  if (!root) return;
  const sidebar = document.getElementById("vendor-sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  const menuToggle = document.getElementById("menu-toggle");
  const toast = bootstrap.Toast.getOrCreateInstance(document.getElementById("vendor-toast"), { delay: 3200 });
  function showToast(message) { document.getElementById("vendor-toast-message").textContent = message; toast.show(); }
  function money(value) { return "\u20B1" + Number(value || 0).toFixed(2); }
  function closeSidebar() { sidebar.classList.remove("is-open"); backdrop.classList.remove("is-visible"); menuToggle.setAttribute("aria-expanded", "false"); }
  menuToggle.addEventListener("click", () => { const open = sidebar.classList.toggle("is-open"); backdrop.classList.toggle("is-visible", open); menuToggle.setAttribute("aria-expanded", String(open)); });
  backdrop.addEventListener("click", closeSidebar);
  document.querySelectorAll(".side-link").forEach((link) => link.addEventListener("click", () => { document.querySelectorAll(".side-link").forEach((item) => item.classList.remove("active")); link.classList.add("active"); closeSidebar(); }));
  document.getElementById("vendor-logout").addEventListener("click", async () => {
    try { await signOut(auth); sessionStorage.removeItem("sb-epalengke-auth-email"); sessionStorage.removeItem("sb-epalengke-auth-role"); window.location.replace("sign-in.html"); }
    catch (error) { console.error("Could not sign out vendor.", error); showToast("Sign out failed. Please try again."); }
  });

  const productBody = document.getElementById("vendor-products-body");
  const orderBody = document.getElementById("vendor-orders-body");
  const productForm = document.getElementById("vendor-product-form");
  let currentVendor = null;
  let products = [];
  let orders = [];
  function rowCell(row, text) { const cell = document.createElement("td"); cell.textContent = text == null ? "\u2014" : String(text); row.append(cell); }
  function badge(status) { const state = document.createElement("span"); state.className = "status " + (status === "active" || isCompletedOrderStatus(status) ? "approved" : status === "cancelled" || status === "disabled" ? "rejected" : status === "preparing" ? "processing" : "pending"); state.textContent = String(status || "pending").charAt(0).toUpperCase() + String(status || "pending").slice(1); return state; }
  function renderProducts() {
    productBody.replaceChildren();
    if (!products.length) { const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 6; cell.className = "empty-row"; cell.textContent = "You have not listed any products yet."; row.append(cell); productBody.append(row); }
    products.forEach((product) => {
      const row = document.createElement("tr");
      rowCell(row, product.name);
      rowCell(row, product.category);
      rowCell(row, money(product.price) + " / " + (product.unit || "unit"));
      rowCell(row, product.stock);
      const status = document.createElement("td"); status.append(badge(product.status)); row.append(status);
      const actions = document.createElement("td");
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "btn-admin"; edit.dataset.productAction = "edit"; edit.dataset.id = product.id; edit.textContent = "Edit";
      const toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "btn-admin ms-1"; toggle.dataset.productAction = "toggle"; toggle.dataset.id = product.id; toggle.textContent = product.status === "active" ? "Disable" : "Enable";
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "btn-admin btn-reject ms-1"; remove.dataset.productAction = "remove"; remove.dataset.id = product.id; remove.textContent = "Remove";
      actions.append(edit, toggle, remove); row.append(actions); productBody.append(row);
    });
    document.getElementById("vendor-active-products").textContent = String(products.filter((item) => item.status === "active").length);
  }
  function renderOrders() {
    orderBody.replaceChildren();
    if (!orders.length) { const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 6; cell.className = "empty-row"; cell.textContent = "New customer orders will appear here."; row.append(cell); orderBody.append(row); }
    orders.forEach((order) => {
      const row = document.createElement("tr");
      rowCell(row, "#" + order.id.slice(-8).toUpperCase());
      rowCell(row, order.customerName || order.customerEmail || "Customer");
      rowCell(row, (order.items || []).map((item) => item.name + " \u00D7 " + item.quantity).join(", "));
      rowCell(row, money(order.total));
      const state = document.createElement("td"); state.append(badge(order.status)); row.append(state);
      const actions = document.createElement("td");
      if (order.status === "pending" || order.status === "preparing") {
        const update = document.createElement("button"); update.type = "button"; update.className = "btn-admin btn-approve"; update.dataset.orderAction = order.status === "pending" ? "preparing" : "completed"; update.dataset.id = order.id; update.textContent = order.status === "pending" ? "Accept order" : "Complete"; actions.append(update);
        const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn-admin btn-reject ms-1"; cancel.dataset.orderAction = "cancelled"; cancel.dataset.id = order.id; cancel.textContent = "Cancel"; actions.append(cancel);
      } else actions.textContent = "No action";
      row.append(actions); orderBody.append(row);
    });
    document.getElementById("vendor-open-orders").textContent = String(orders.filter((order) => order.status === "pending" || order.status === "preparing").length);
    document.getElementById("vendor-completed-sales").textContent = money(orders.filter((order) => isCompletedOrderStatus(order.status)).reduce((sum, order) => sum + Number(order.total || 0), 0));
  }
  productForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!currentVendor) return;
    const button = productForm.querySelector("button[type='submit']");
    button.disabled = true;
    try {
      const values = {
        name: document.getElementById("product-name").value.trim(),
        category: document.getElementById("product-category").value,
        price: Number(document.getElementById("product-price").value),
        unit: document.getElementById("product-unit").value.trim(),
        stock: Number(document.getElementById("product-stock").value),
        updatedAt: serverTimestamp()
      };
      if (productForm.dataset.editId) {
        await updateDoc(doc(db, "products", productForm.dataset.editId), values);
        showToast("Product changes saved.");
      } else {
        await addDoc(collection(db, "products"), { ...values, vendorUid: currentVendor.uid, vendorName: currentVendor.name, status: "active", createdAt: serverTimestamp() });
        showToast("Product saved and published to the marketplace.");
      }
      productForm.reset();
      delete productForm.dataset.editId;
      document.getElementById("vendor-product-submit").textContent = "Add product";
      document.getElementById("product-cancel-edit").hidden = true;
    } catch (error) { console.error("Could not save product.", error); showToast("Product save failed. Check your connection and vendor permissions."); }
    finally { button.disabled = false; }
  });
  productBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-product-action]");
    if (!button) return;
    const product = products.find((item) => item.id === button.dataset.id);
    if (!product) return;
    if (button.dataset.productAction === "edit") {
      productForm.dataset.editId = product.id;
      document.getElementById("product-name").value = product.name;
      document.getElementById("product-category").value = product.category;
      document.getElementById("product-price").value = product.price;
      document.getElementById("product-unit").value = product.unit || "unit";
      document.getElementById("product-stock").value = product.stock;
      document.getElementById("vendor-product-submit").textContent = "Save changes";
      document.getElementById("product-cancel-edit").hidden = false;
      productForm.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    button.disabled = true;
    try {
      if (button.dataset.productAction === "remove") await deleteDoc(doc(db, "products", product.id));
      else await updateDoc(doc(db, "products", product.id), { status: product.status === "active" ? "disabled" : "active", updatedAt: serverTimestamp() });
      showToast("Product changes saved.");
    } catch (error) { console.error("Could not update product.", error); showToast("Product update failed. Check your Firebase permissions."); button.disabled = false; }
  });
  document.getElementById("product-cancel-edit").addEventListener("click", () => {
    productForm.reset();
    delete productForm.dataset.editId;
    document.getElementById("vendor-product-submit").textContent = "Add product";
    document.getElementById("product-cancel-edit").hidden = true;
  });
  orderBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-order-action]");
    if (!button) return;
    button.disabled = true;
    try { await updateDoc(doc(db, "orders", button.dataset.id), { status: button.dataset.orderAction, updatedAt: serverTimestamp() }); showToast("Order status updated."); }
    catch (error) { console.error("Could not update order.", error); showToast("Order update failed. Check your Firebase permissions."); button.disabled = false; }
  });
  document.getElementById("vendor-global-search").addEventListener("input", (event) => {
    const value = event.target.value.toLowerCase();
    [productBody, orderBody].forEach((body) => body.querySelectorAll("tr").forEach((row) => row.hidden = !row.textContent.toLowerCase().includes(value)));
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.replace("sign-in.html?source=vendor"); return; }
    try {
      const profile = await loadUserProfile(user);
      if (normalizedRole(profile.role) !== "vendor" || normalizedRole(profile.status) !== "approved") { window.location.replace("sign-in.html?source=vendor"); return; }
      document.documentElement.classList.remove("admin-session-pending");
      currentVendor = { uid: user.uid, email: user.email, name: profile.name || user.displayName || "Vendor" };
      document.getElementById("vendor-name").textContent = currentVendor.name;
      document.getElementById("vendor-email").textContent = user.email || profile.email || "Approved vendor";
      onSnapshot(collection(db, "categories"), (snapshot) => {
        const select = document.getElementById("product-category");
        const selected = select.value;
        select.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Choose";
        select.append(placeholder);
        snapshot.docs.forEach((category) => {
          const option = document.createElement("option");
          option.value = category.data().name;
          option.textContent = category.data().name;
          select.append(option);
        });
        if (snapshot.empty) ["Vegetables", "Fruits", "Meat & Poultry", "Seafood", "Rice & Grains", "Groceries", "Other"].forEach((name) => {
          const option = document.createElement("option"); option.value = name; option.textContent = name; select.append(option);
        });
        if ([...select.options].some((option) => option.value === selected)) select.value = selected;
      }, (error) => { console.error("Could not load product categories.", error); showToast("Product categories could not be loaded."); });
      document.getElementById("vendor-date").textContent = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date());
      onSnapshot(query(collection(db, "products"), where("vendorUid", "==", user.uid)), (snapshot) => { products = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })); renderProducts(); }, (error) => { console.error("Could not load vendor products.", error); showToast("Products could not be loaded."); });
      onSnapshot(query(collection(db, "orders"), where("vendorUid", "==", user.uid)), (snapshot) => { orders = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })); renderOrders(); }, (error) => { console.error("Could not load vendor orders.", error); showToast("Orders could not be loaded."); });
    } catch (error) { console.error("Could not verify vendor access.", error); window.location.replace("sign-in.html?source=vendor"); }
  });
})();

const contactForm = document.querySelector('.contact-form');
const contactButton = contactForm.querySelector('button[type="submit"]');
const contactStatus = contactForm.querySelector('.contact-status');
const sendError = 'Your message could not be sent. Please try again.';

function showContactStatus(state, message) {
  contactStatus.dataset.state = state;
  contactStatus.textContent = message;
}

contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (contactButton.disabled) return;

  const details = Object.fromEntries(new FormData(contactForm));
  contactButton.disabled = true;
  showContactStatus('pending', 'Sending your message…');

  try {
    const response = await fetch(contactForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details)
    });
    const result = await response.json();

    if (response.ok && result.sent === true) {
      contactForm.reset();
      showContactStatus('success', 'Thanks! Your message has been sent.');
    } else {
      showContactStatus('error', result.error || sendError);
    }
  } catch {
    showContactStatus('error', sendError);
  } finally {
    contactButton.disabled = false;
  }
});

contactButton.disabled = false;

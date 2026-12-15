// Donation form: creates an order on the server, then opens the gateway's checkout (Razorpay or Cashfree).
// No card data passes through this script. The server confirms payment by webhook,
// so the page never marks a donation as paid on its own say-so.
(function () {
  var form = document.getElementById('donate-form');
  if (!form) return;
  var status = document.getElementById('donate-status');
  // All wording comes from the site settings, through data attributes on the form.
  var data = form.dataset;
  var msg = {
    busy: data.msgBusy || '',
    fail: data.msgFail || '',
    rupeesInvalid: data.msgAmount || '',
    phone: data.msgPhone || '',
    thanks: data.msgThanks || '',
    thanksPending: data.msgThanksPending || ''
  };

  form.querySelectorAll('[data-amount]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      form.elements.amount.value = btn.getAttribute('data-amount');
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var rupees = Number(form.elements.amount.value);
    if (!Number.isInteger(rupees) || rupees < 1) {
      status.textContent = msg.rupeesInvalid;
      return;
    }
    var tokenField = form.querySelector('[name="cf-turnstile-response"]');
    var turnstileToken = tokenField ? tokenField.value : '';
    status.textContent = msg.busy;

    fetch('/api/donations/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amountPaise: rupees * 100,
        designation: form.elements.designation.value,
        name: form.elements.name.value,
        email: form.elements.email.value,
        phone: form.elements.phone ? form.elements.phone.value : '',
        turnstileToken: turnstileToken
      })
    })
      .then(function (res) {
        if (res.ok) return res.json();
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (body.error === 'phone_required' || body.error === 'invalid_phone') {
            throw new Error('phone');
          }
          throw new Error('order_failed');
        });
      })
      .then(function (order) {
        if (order.provider === 'cashfree') {
          return openCashfree(order);
        }
        var rzp = new window.Razorpay({
          key: order.keyId,
          amount: order.amountPaise,
          currency: order.currency,
          name: order.name,
          order_id: order.providerOrderId,
          prefill: order.prefill,
          theme: { color: '#0f5c4a' },
          handler: function () {
            status.textContent = msg.thanks;
          }
        });
        rzp.on('payment.failed', function () {
          status.textContent = msg.fail;
        });
        rzp.open();
        status.textContent = '';
      })
      .catch(function (err) {
        status.textContent = err && err.message === 'phone' ? msg.phone : msg.fail;
      });
  });

  // Cashfree Checkout (JS SDK v3). The browser only receives a session token, never secrets.
  function openCashfree(order) {
    if (typeof window.Cashfree !== 'function') {
      status.textContent = msg.fail;
      return;
    }
    var cashfree = window.Cashfree({ mode: order.checkoutMode === 'production' ? 'production' : 'sandbox' });
    status.textContent = '';
    cashfree
      .checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: '_modal' })
      .then(function (result) {
        if (result && result.error) {
          status.textContent = msg.fail;
          return;
        }
        status.textContent = msg.thanksPending;
      });
  }
})();

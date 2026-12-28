import React, { useMemo } from 'react';
import { loadWhop } from '@whop/elements';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';

const WhopCheckout = ({ order, returnUrl }) => {
  const whopElements = useMemo(() => loadWhop(), []);

  const handleComplete = (result) => {
    if (result.result !== 'payment') return;

    const destination = new URL(returnUrl);
    destination.searchParams.set('payment', result.paymentId);
    destination.searchParams.set('status', 'succeeded');
    window.location.assign(destination.toString());
  };

  return (
    <WhopElements elements={whopElements}>
      <Checkout
        items={order.items}
        metadata={{ order_id: order.order_id }}
        returnUrl={returnUrl}
        onComplete={handleComplete}
      >
        <CheckoutElement />
      </Checkout>
    </WhopElements>
  );
};

export default WhopCheckout;

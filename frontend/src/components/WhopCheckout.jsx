import React from 'react';
import { loadWhop } from '@whop/elements';
import { Checkout, CheckoutElement, WhopElements } from '@whop/elements-react';

const whopElements = loadWhop();

const WhopCheckout = ({ order, returnUrl }) => (
  <WhopElements elements={whopElements}>
    <Checkout
      items={order.items}
      metadata={{ order_id: order.order_id }}
      returnUrl={returnUrl}
    >
      <CheckoutElement />
    </Checkout>
  </WhopElements>
);

export default WhopCheckout;

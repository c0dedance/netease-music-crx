import React, { useEffect, useState } from "react";

import App from "~popup/App";
import { popupInit } from "~popup/store";

export default function Popup() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    popupInit()
      .then(() => setReady(true))
      .catch(() => setReady(true));
  }, []);

  if (!ready) {
    return null;
  }

  return <App />;
}

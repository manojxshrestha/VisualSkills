import { registerRoot } from "remotion";
import React from "react";
import { RemotionComposition as SaaSCommercial9x16Comp } from "./compositions/SaaSCommercial9x16";
import { RemotionComposition as SaaSCommercial16x9Comp } from "./compositions/SaaSCommercial16x9";

const Root: React.FC = () => {
  return (
    <>
      <SaaSCommercial9x16Comp />
      <SaaSCommercial16x9Comp />
    </>
  );
};

registerRoot(Root);
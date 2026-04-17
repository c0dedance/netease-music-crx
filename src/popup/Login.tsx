import React from "react";
import { useSnapshot } from "valtio";
import { useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import store, * as storeUtils from "./store";
import { DOMAIN } from "~utils";

export default function Login() {
  const snap = useSnapshot(store);
  const navigate = useNavigate();

  const openWebLogin = () => {
    chrome.tabs.create({ url: DOMAIN + "/" });
  };

  const syncAfterWebLogin = async () => {
    try {
      await storeUtils.syncLoginFromWebCookie();
      navigate("/", { replace: true });
    } catch {
      /* message 已由 store 展示 */
    }
  };

  return (
    <Box sx={{ width: 400, m: 4 }}>
      <Box sx={{ m: 3, textAlign: "center" }}>
        <Typography variant="h5">网页版登录</Typography>
      </Box>
      <Typography
        variant="body2"
        sx={{ mb: 2, px: 1, color: "text.secondary" }}
      >
        请先在标签页中打开网易云音乐网页版并完成登录，Cookie 与扩展内 API
        请求同源共享；然后回到本页点击「我已登录，同步状态」。
      </Typography>
      {snap.message && (
        <Box sx={{ my: 2 }}>
          <Alert severity={snap.isErr ? "error" : "success"}>
            {snap.message}
          </Alert>
        </Box>
      )}
      <Button
        fullWidth
        size="large"
        variant="contained"
        color="primary"
        onClick={openWebLogin}
        sx={{ fontSize: "1.1rem", mb: 2 }}
      >
        打开网页版登录
      </Button>
      <Button
        fullWidth
        size="large"
        variant="outlined"
        color="primary"
        onClick={() => void syncAfterWebLogin()}
        sx={{ fontSize: "1.1rem", mb: 2 }}
      >
        我已登录，同步状态
      </Button>
      <Button
        fullWidth
        size="medium"
        onClick={() => navigate("/", { replace: true })}
      >
        返回首页
      </Button>
    </Box>
  );
}

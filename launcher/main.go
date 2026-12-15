//go:build windows

package main

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const url = "http://127.0.0.1:3787"

func hide(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}

func healthy() bool {
	client := http.Client{Timeout: time.Second}
	r, err := client.Get(url + "/api/health")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(r.Body, 1024))
	return r.StatusCode == 200 && strings.Contains(string(data), `"app":"yangmao"`)
}
func start() error {
	file, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Dir(file)
	if err = os.Chdir(dir); err != nil {
		return err
	}
	if strings.HasPrefix(filepath.Base(file), "停止") {
		if !healthy() {
			return nil
		}
		if _, err := os.Stat("data/active"); err != nil {
			return fmt.Errorf("当前服务由其他目录启动，请从原目录停止。")
		}
		if err := os.WriteFile("data/stop", []byte("stop"), 0600); err != nil {
			return err
		}
		for i := 0; i < 50; i++ {
			if !healthy() {
				return nil
			}
			time.Sleep(250 * time.Millisecond)
		}
		return fmt.Errorf("服务未停止，请查看日志。")
	}
	if !healthy() {
		app := exec.Command(filepath.Join(dir, "runtime", "node.exe"), "dist/server.cjs")
		app.Env = append(os.Environ(), "PORT=3787", "DATA_DIR=data", "PORTABLE=1", "DEV=0")
		hide(app)
		if err = app.Start(); err != nil {
			return err
		}
		for i := 0; i < 60 && !healthy(); i++ {
			time.Sleep(250 * time.Millisecond)
		}
		if !healthy() {
			return fmt.Errorf("无法启动，请检查端口 3787 和 logs 目录。")
		}
	}
	if os.Getenv("YM_NO_BROWSER") == "1" {
		return nil
	}
	browser := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
	return browser.Start()
}
func main() {
	if err := start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		if executable, pathErr := os.Executable(); pathErr == nil {
			dir := filepath.Join(filepath.Dir(executable), "logs")
			if os.MkdirAll(dir, 0700) == nil {
				now := time.Now().In(time.FixedZone("CST", 8*60*60))
				name := "launcher-" + now.Format("2006-01-02") + ".log"
				if log, logErr := os.OpenFile(filepath.Join(dir, name), os.O_APPEND|os.O_WRONLY|os.O_CREATE, 0600); logErr == nil {
					fmt.Fprintln(log, now.Format(time.RFC3339), err)
					log.Close()
				}
			}
		}
		if os.Getenv("YM_NO_BROWSER") != "1" {
			dll := syscall.NewLazyDLL("user32.dll")
			message := dll.NewProc("MessageBoxW")
			text, _ := syscall.UTF16PtrFromString(err.Error())
			name, _ := syscall.UTF16PtrFromString("羊毛助手")
			message.Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(name)), 16)
		}
		os.Exit(1)
	}
}

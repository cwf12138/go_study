package chatgpt

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

const bigModelEndpoint = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
const defaultBigModel = "glm-4.5-flash"

type BigModel struct {
	apiKey string
	model  string
	client *http.Client
	active chan struct{}
}

func NewBigModel(apiKey, model string) *BigModel {
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return nil
	}
	model = strings.TrimSpace(model)
	if model == "" {
		model = defaultBigModel
	}
	return &BigModel{apiKey: apiKey, model: model, active: make(chan struct{}, 1), client: &http.Client{
		Timeout:       60 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (b *BigModel) Model() string { return b.model }

func (b *BigModel) Recommend(ctx context.Context, in MealRequest) (Recommendation, error) {
	if in.Model != b.model {
		return Recommendation{}, errors.New("所选模型与本机智谱配置不同，请刷新 AI 状态")
	}
	content, err := b.complete(ctx, mealInstructions, in, 2048)
	if err != nil {
		return Recommendation{}, err
	}
	return decodeRecommendation(content, in)
}

func (b *BigModel) complete(ctx context.Context, instructions string, in any, maxTokens int) (string, error) {
	release, err := b.acquire()
	if err != nil {
		return "", err
	}
	defer release()
	return b.completeAcquired(ctx, instructions, in, maxTokens, false)
}

func (b *BigModel) acquire() (func(), error) {
	if strings.ContainsAny(b.apiKey, " \t\r\n") {
		return nil, errors.New("智谱密钥含空格或换行，请检查服务配置")
	}
	select {
	case b.active <- struct{}{}:
		return func() { <-b.active }, nil
	default:
		return nil, errors.New("智谱正在处理另一条请求，请稍后重试")
	}
}

func (b *BigModel) completeAcquired(ctx context.Context, instructions string, in any, maxTokens int, fast bool) (string, error) {
	input, _ := json.Marshal(in)
	payload := map[string]any{
		"model": b.model, "stream": false, "max_tokens": maxTokens, "temperature": 0.4,
		"response_format": map[string]string{"type": "json_object"},
		"messages": []map[string]string{
			{"role": "system", "content": instructions},
			{"role": "user", "content": string(input)},
		},
	}
	if b.model == "glm-4.7" || strings.HasPrefix(b.model, "glm-4.7-") ||
		fast && (strings.HasPrefix(b.model, "glm-4.5") || strings.HasPrefix(b.model, "glm-4.6")) {
		payload["thinking"] = map[string]string{"type": "disabled"}
	}
	raw, err := b.postJSON(ctx, bigModelEndpoint, payload, "bigmodel_inference")
	if err != nil {
		return "", err
	}
	var result struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
	}
	if json.Unmarshal(raw, &result) != nil || len(result.Choices) != 1 {
		return "", errors.New("智谱未返回有效响应")
	}
	choice := result.Choices[0]
	if choice.FinishReason != "stop" {
		return "", errors.New("智谱没有完成这次生成，可以简化描述后重试")
	}
	return choice.Message.Content, nil
}

func (b *BigModel) postJSON(ctx context.Context, endpoint string, payload any, stage string) ([]byte, error) {
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("无法创建智谱请求")
	}
	req.Header.Set("Authorization", "Bearer "+b.apiKey)
	req.Header.Set("Content-Type", "application/json")
	res, err := b.client.Do(req)
	if err != nil {
		failure := bigModelTransportFailure(req, err)
		failure.Stage = stage
		return nil, failure
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, bigModelFailure(res.StatusCode)
	}

	const maxResponse = 256 << 10
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxResponse+1))
	if err != nil || len(raw) > maxResponse {
		return nil, errors.New("智谱响应中断或超出大小限制")
	}
	return raw, nil
}

func bigModelTransportFailure(req *http.Request, err error) *RequestFailure {
	proxy, _ := http.ProxyFromEnvironment(req)
	failure := &RequestFailure{Stage: "bigmodel_inference", ProxyPlanned: proxy != nil}
	var dns *net.DNSError
	var certificate *tls.CertificateVerificationError
	var tlsRecord tls.RecordHeaderError
	var netErr net.Error
	var operation *net.OpError
	switch {
	case errors.Is(err, context.Canceled):
		failure.Format, failure.Hint = "cancelled", "本次请求已取消。"
	case errors.As(err, &certificate):
		failure.Format, failure.Hint = "tls_certificate", "无法验证智谱连接的证书，请检查电脑时间及当前网络的证书设置。"
	case errors.As(err, &tlsRecord):
		failure.Format, failure.Hint = "tls_protocol", "TLS 握手收到了异常数据，请检查当前网络或代理地址。"
	case errors.As(err, &dns) && !dns.Timeout():
		failure.Format, failure.Hint = "dns", "域名解析失败，请检查 DNS 或代理主机是否可达。"
	case errors.As(err, &operation) && operation.Op == "proxyconnect":
		failure.Format, failure.Hint = "proxy_connect", "无法通过代理建立连接，请确认代理正在运行且地址正确。"
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()):
		failure.Format, failure.Hint = "timeout", "连接或等待智谱响应超时，请检查当前网络，再手动重试。"
	default:
		failure.Format, failure.Hint = "connection", "连接在收到 HTTP 响应前失败，请检查当前 Daynest 服务的外部网络或代理。"
	}
	return failure
}

func bigModelFailure(status int) error {
	switch status {
	case http.StatusBadRequest, http.StatusNotFound:
		return fmt.Errorf("智谱未接受当前模型或请求（HTTP %d），请核对模型配置", status)
	case http.StatusUnauthorized, http.StatusForbidden:
		return fmt.Errorf("智谱未授权此请求（HTTP %d），请检查密钥和模型权限", status)
	case http.StatusPaymentRequired:
		return errors.New("智谱账号额度或余额不足（HTTP 402）")
	case http.StatusTooManyRequests:
		return errors.New("智谱请求受限（HTTP 429），请稍后再试或检查账号额度")
	default:
		return fmt.Errorf("智谱服务暂不可用（HTTP %d），请稍后重试", status)
	}
}

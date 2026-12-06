package httpapi

import (
	"context"
	"encoding/binary"
	"net/http"
	"os/exec"
	"strings"
	"time"
	"unicode"

	"github.com/example/studyflow/internal/domain"
)

var vocabularySpeechSlots = make(chan struct{}, 2)

func (s *Server) speakVocabulary(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Text   string `json:"text"`
		Locale string `json:"locale"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, invalidJSON(err))
		return
	}
	voice := map[string]string{"en-US": "en-us", "en-GB": "en-gb"}[body.Locale]
	text := strings.TrimSpace(body.Text)
	if voice == "" || len(text) > 480 || !validPronunciationText(text) {
		writeError(w, domain.ErrInvalidInput)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	unavailable := func() {
		writeJSON(w, http.StatusServiceUnavailable, envelope{"error": envelope{
			"code": "pronunciation_unavailable", "message": "服务器发音暂不可用，请稍后重试。",
		}})
	}
	select {
	case vocabularySpeechSlots <- struct{}{}:
		defer func() { <-vocabularySpeechSlots }()
	default:
		unavailable()
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "espeak-ng", "--stdout", "--stdin", "-v", voice, "-s", "150")
	command.Stdin = strings.NewReader(text)
	wav, err := command.Output()
	if err != nil || len(wav) <= 44 || len(wav) > 512<<10 || string(wav[:4]) != "RIFF" || string(wav[36:40]) != "data" {
		unavailable()
		return
	}
	// eSpeak uses placeholder sizes when writing WAV to stdout.
	binary.LittleEndian.PutUint32(wav[4:8], uint32(len(wav)-8))
	binary.LittleEndian.PutUint32(wav[40:44], uint32(len(wav)-44))
	writeJSON(w, http.StatusOK, envelope{"data": envelope{"wav": wav}})
}

func validPronunciationText(text string) bool {
	hasLetter, count := false, 0
	for _, char := range text {
		count++
		if count > 80 {
			return false
		}
		switch {
		case unicode.IsLetter(char) && unicode.Is(unicode.Latin, char):
			hasLetter = true
		case unicode.IsMark(char), char >= '0' && char <= '9', strings.ContainsRune(" ’'-.&,/()!?;", char):
		default:
			return false
		}
	}
	return hasLetter
}

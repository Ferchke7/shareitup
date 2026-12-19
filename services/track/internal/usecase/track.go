package usecase

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shareitup/services/track/internal/domain"
)

type TrackUsecase struct {
	repo domain.TrackRepo
}

func NewTrackUsecase(repo domain.TrackRepo) *TrackUsecase {
	return &TrackUsecase{repo: repo}
}

func (uc *TrackUsecase) CreateTrack(ctx context.Context, teamID, userID, userName, userEmail, title, desc string, kind domain.TrackKind, unit domain.PlanningUnit, policy, dueDate string) (*domain.Track, error) {
	title = strings.TrimSpace(title)
	if teamID == "" || title == "" {
		return nil, domain.ErrInvalidInput
	}
	if kind == "" {
		kind = domain.KindTogether
	}
	if unit == "" {
		unit = domain.UnitHours
	}
	if policy == "" {
		policy = "participants"
	}
	t := &domain.Track{
		ID:               uuid.NewString(),
		TeamID:           teamID,
		OwnerID:          userID,
		Title:            title,
		Description:      desc,
		Kind:             kind,
		PlanningUnit:     unit,
		ItemPolicy:       policy,
		DueDate:          dueDate,
		Status:           "active",
		ParticipantCount: 1,
		CreatedAt:        time.Now().UTC(),
	}
	if err := uc.repo.CreateTrack(ctx, t, userName, userEmail); err != nil {
		return nil, err
	}
	details := fmt.Sprintf("mode: %s · unit: %s", t.Kind, t.PlanningUnit)
	if t.DueDate != "" {
		details += fmt.Sprintf(" · due: %s", t.DueDate)
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     t.ID,
		ActorID:     userID,
		ActorName:   userName,
		Category:    "track",
		Action:      "track_created",
		TargetID:    t.ID,
		TargetTitle: t.Title,
		Details:     details,
	})
	return t, nil
}

func (uc *TrackUsecase) UpdateTrack(ctx context.Context, trackID, actorID, actorName string, patch domain.TrackPatch) (*domain.Track, error) {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return nil, err
	}
	if !domain.CanEditTrackRole(role) {
		return nil, domain.ErrForbidden
	}
	prev, err := uc.repo.GetTrack(ctx, trackID, actorID)
	if err != nil {
		return nil, err
	}
	if patch.Title != nil {
		trimmed := strings.TrimSpace(*patch.Title)
		if trimmed == "" {
			return nil, domain.ErrInvalidInput
		}
		patch.Title = &trimmed
	}
	updated, err := uc.repo.UpdateTrack(ctx, trackID, patch)
	if err != nil {
		return nil, err
	}
	// Record clear audit trail event(s)
	var changes []string
	cat := "track"
	act := "track_updated"
	if patch.DueDate != nil && *patch.DueDate != prev.DueDate {
		fromDue := prev.DueDate
		if fromDue == "" {
			fromDue = "none"
		}
		toDue := *patch.DueDate
		if toDue == "" {
			toDue = "none"
		}
		changes = append(changes, fmt.Sprintf("deadline %s → %s", fromDue, toDue))
		cat = "plan"
		act = "deadline_changed"
	}
	if patch.Title != nil && *patch.Title != prev.Title {
		changes = append(changes, fmt.Sprintf("title «%s» → «%s»", prev.Title, *patch.Title))
	}
	if patch.PlanningUnit != nil && *patch.PlanningUnit != prev.PlanningUnit {
		changes = append(changes, fmt.Sprintf("unit %s → %s", prev.PlanningUnit, *patch.PlanningUnit))
		cat = "plan"
	}
	if patch.Kind != nil && *patch.Kind != prev.Kind {
		changes = append(changes, fmt.Sprintf("mode %s → %s", prev.Kind, *patch.Kind))
	}
	if len(changes) > 0 {
		_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
			TrackID:     trackID,
			ActorID:     actorID,
			ActorName:   actorName,
			Category:    cat,
			Action:      act,
			TargetID:    trackID,
			TargetTitle: updated.Title,
			Details:     strings.Join(changes, " · "),
		})
	}
	return updated, nil
}

func (uc *TrackUsecase) ListTracks(ctx context.Context, teamID, userID string) ([]domain.Track, error) {
	return uc.repo.ListTracks(ctx, teamID, userID)
}

func (uc *TrackUsecase) GetSnapshot(ctx context.Context, trackID, userID string) (*domain.TrackSnapshot, error) {
	tr, err := uc.repo.GetTrack(ctx, trackID, userID)
	if err != nil {
		return nil, err
	}
	if userID != "" {
		ok, err := uc.repo.HasTrackAccess(ctx, trackID, userID)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, domain.ErrForbidden
		}
	}
	myRole, err := uc.repo.GetParticipantRole(ctx, trackID, userID)
	if err != nil {
		myRole = "editor"
	}
	parts, err := uc.repo.ListParticipants(ctx, trackID)
	if err != nil {
		return nil, err
	}
	items, err := uc.repo.ListItems(ctx, trackID, userID)
	if err != nil {
		return nil, err
	}
	hist, err := uc.repo.ListHistory(ctx, trackID, 100)
	if err != nil {
		return nil, err
	}
	events, err := uc.repo.ListTrackEvents(ctx, trackID, "", 200)
	if err != nil {
		events = []domain.TrackEvent{}
	}
	return &domain.TrackSnapshot{
		Track:        *tr,
		MyRole:       myRole,
		Participants: parts,
		Items:        items,
		History:      hist,
		Events:       events,
	}, nil
}

func (uc *TrackUsecase) ListTrackEvents(ctx context.Context, trackID, category string) ([]domain.TrackEvent, error) {
	return uc.repo.ListTrackEvents(ctx, trackID, category, 250)
}

func (uc *TrackUsecase) UpdateParticipantRole(ctx context.Context, trackID, actorID, actorName, targetUserID, role string) error {
	actorRole, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return err
	}
	if !domain.IsAdminTrackRole(actorRole) {
		return domain.ErrForbidden
	}
	targetRole, err := uc.repo.GetParticipantRole(ctx, trackID, targetUserID)
	if err != nil {
		return err
	}
	if targetRole == "owner" || role == "owner" {
		return domain.ErrForbidden
	}
	newRole := domain.NormalizeTrackRole(role)
	if err := uc.repo.UpdateParticipantRole(ctx, trackID, targetUserID, newRole); err != nil {
		return err
	}
	targetName := targetUserID
	if parts, err := uc.repo.ListParticipants(ctx, trackID); err == nil {
		for _, p := range parts {
			if p.UserID == targetUserID {
				targetName = p.UserName
				break
			}
		}
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     actorID,
		ActorName:   actorName,
		Category:    "member",
		Action:      "role_changed",
		TargetID:    targetUserID,
		TargetTitle: targetName,
		Details:     fmt.Sprintf("%s → %s", targetRole, newRole),
	})
	return nil
}

func (uc *TrackUsecase) RemoveParticipant(ctx context.Context, trackID, actorID, actorName, targetUserID string) error {
	actorRole, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return err
	}
	if !domain.IsAdminTrackRole(actorRole) {
		return domain.ErrForbidden
	}
	targetRole, err := uc.repo.GetParticipantRole(ctx, trackID, targetUserID)
	if err != nil {
		return err
	}
	if targetRole == "owner" || targetUserID == actorID {
		return domain.ErrForbidden
	}
	targetName := targetUserID
	if parts, err := uc.repo.ListParticipants(ctx, trackID); err == nil {
		for _, p := range parts {
			if p.UserID == targetUserID {
				targetName = p.UserName
				break
			}
		}
	}
	if err := uc.repo.RemoveParticipant(ctx, trackID, targetUserID); err != nil {
		return err
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     actorID,
		ActorName:   actorName,
		Category:    "member",
		Action:      "member_removed",
		TargetID:    targetUserID,
		TargetTitle: targetName,
		Details:     fmt.Sprintf("previous role: %s", targetRole),
	})
	return nil
}

func (uc *TrackUsecase) notifyOtherParticipants(ctx context.Context, trackID, actorID, actorName, kind, title, body, itemID, noteID string) {
	parts, err := uc.repo.ListParticipants(ctx, trackID)
	if err != nil {
		return
	}
	for _, p := range parts {
		if p.UserID == actorID {
			continue
		}
		_ = uc.repo.CreateNotification(ctx, &domain.Notification{
			ID:        uuid.NewString(),
			UserID:    p.UserID,
			UserEmail: p.UserEmail,
			Kind:      kind,
			Title:     title,
			Body:      body,
			ActorName: actorName,
			TrackID:   trackID,
			ItemID:    itemID,
			NoteID:    noteID,
		})
	}
}

func (uc *TrackUsecase) CreateItem(ctx context.Context, trackID, actorID, groupName, title, desc string, mode domain.ItemMode, assigneeID, assigneeName, addedByName string, unitSize, normHours float64, priority int, difficulty, plannedStart, dueDate string, dependsOn []string, bundle []domain.BundleStep) (*domain.Item, error) {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return nil, err
	}
	if !domain.CanEditTrackRole(role) {
		return nil, domain.ErrForbidden
	}
	title = strings.TrimSpace(title)
	if trackID == "" || title == "" {
		return nil, domain.ErrInvalidInput
	}
	if groupName == "" {
		groupName = "General"
	}
	if mode != domain.ItemModeAssignedTask {
		mode = domain.ItemModeSharedProgress
	}
	if normHours <= 0 {
		normHours = 2.0
	}
	if unitSize <= 0 {
		unitSize = normHours
	}
	if priority <= 0 || priority > 3 {
		priority = 2
	}
	if len(bundle) == 0 {
		bundle = []domain.BundleStep{
			{Label: "Read / study material", Weight: 40},
			{Label: "Practice / exercises", Weight: 40},
			{Label: "Summary note (.md)", Weight: 20},
		}
	}
	status := "todo"
	if assigneeID != "" {
		status = "in_progress"
	}
	it := &domain.Item{
		ID:           uuid.NewString(),
		TrackID:      trackID,
		GroupName:    groupName,
		Title:        title,
		Description:  strings.TrimSpace(desc),
		ItemMode:     mode,
		UnitSize:     unitSize,
		NormHours:    normHours,
		Priority:     priority,
		Difficulty:   difficulty,
		TaskStatus:   status,
		AssigneeID:   assigneeID,
		AssigneeName: assigneeName,
		AddedByName:  addedByName,
		DependsOn:    dependsOn,
		PlannedStart: strings.TrimSpace(plannedStart),
		DueDate:      strings.TrimSpace(dueDate),
		StudyBundle:  bundle,
		TeamPercents: map[string]int{},
		CreatedAt:    time.Now().UTC(),
	}
	if err := uc.repo.CreateItem(ctx, it); err != nil {
		return nil, err
	}
	details := fmt.Sprintf("~%.1fh · %s", it.NormHours, it.GroupName)
	if it.PlannedStart != "" || it.DueDate != "" {
		details += fmt.Sprintf(" · %s→%s", it.PlannedStart, it.DueDate)
	}
	if it.AssigneeName != "" {
		details += fmt.Sprintf(" · assignee: %s", it.AssigneeName)
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     actorID,
		ActorName:   addedByName,
		Category:    "item",
		Action:      "item_created",
		TargetID:    it.ID,
		TargetTitle: it.Title,
		Details:     details,
	})
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if assigneeID != "" && assigneeID != actorID {
			_ = uc.repo.CreateNotification(bg, &domain.Notification{
				UserID:    assigneeID,
				Kind:      "task_assigned",
				Title:     fmt.Sprintf("%s assigned you «%s»", addedByName, it.Title),
				Body:      it.GroupName,
				ActorName: addedByName,
				TrackID:   trackID,
				ItemID:    it.ID,
			})
		}
		uc.notifyOtherParticipants(bg, trackID, actorID, addedByName, "item_added", fmt.Sprintf("%s added «%s»", addedByName, it.Title), it.GroupName, it.ID, "")
	}()
	return it, nil
}

// ImportBlueprintItems creates a batch of book chapters, lectures, or goal milestones
// with optional automatic sequential predecessor chaining (chapter N depends on chapter N-1).
func (uc *TrackUsecase) ImportBlueprintItems(ctx context.Context, trackID, actorID, actorName string, chapters []domain.ImportChapterInput) ([]domain.Item, error) {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return nil, err
	}
	if !domain.CanEditTrackRole(role) {
		return nil, domain.ErrForbidden
	}
	if len(chapters) == 0 || len(chapters) > 120 {
		return nil, domain.ErrInvalidInput
	}
	created := make([]domain.Item, 0, len(chapters))
	prevID := ""
	for _, ch := range chapters {
		title := strings.TrimSpace(ch.Title)
		if title == "" {
			continue
		}
		group := strings.TrimSpace(ch.GroupName)
		if group == "" {
			group = "Chapters"
		}
		nh := ch.NormHours
		if nh <= 0 {
			nh = 2.0
		}
		us := ch.UnitSize
		if us <= 0 {
			us = nh
		}
		prio := ch.Priority
		if prio <= 0 || prio > 3 {
			prio = 2
		}
		var deps []string
		if ch.SequentialPrev && prevID != "" {
			deps = []string{prevID}
		}
		bundle := ch.StudyBundle
		if len(bundle) == 0 {
			bundle = []domain.BundleStep{
				{Label: "Read / study material", Weight: 50},
				{Label: "Practice / notes", Weight: 50},
			}
		}
		it := &domain.Item{
			ID:           uuid.NewString(),
			TrackID:      trackID,
			GroupName:    group,
			Title:        title,
			Description:  strings.TrimSpace(ch.Description),
			ItemMode:     domain.ItemModeSharedProgress,
			UnitSize:     us,
			NormHours:    nh,
			Priority:     prio,
			TaskStatus:   "todo",
			AddedByName:  actorName,
			DependsOn:    deps,
			StudyBundle:  bundle,
			TeamPercents: map[string]int{},
			CreatedAt:    time.Now().UTC(),
		}
		if err := uc.repo.CreateItem(ctx, it); err != nil {
			return nil, err
		}
		created = append(created, *it)
		prevID = it.ID
	}
	if len(created) > 0 {
		_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
			TrackID:     trackID,
			ActorID:     actorID,
			ActorName:   actorName,
			Category:    "plan",
			Action:      "plan_updated",
			TargetID:    trackID,
			TargetTitle: fmt.Sprintf("%d items", len(created)),
			Details:     fmt.Sprintf("imported %d blueprint chapters/milestones", len(created)),
		})
	}
	return created, nil
}

func (uc *TrackUsecase) UpdateItem(ctx context.Context, trackID, itemID, actorID, actorName string, patch domain.ItemPatch) error {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return err
	}
	if !domain.CanEditTrackRole(role) {
		return domain.ErrForbidden
	}
	prev, err := uc.repo.GetItem(ctx, trackID, itemID)
	if err != nil {
		return err
	}
	if err := uc.repo.UpdateItem(ctx, trackID, itemID, patch); err != nil {
		return err
	}
	var changes []string
	cat := "item"
	act := "item_updated"
	if patch.NormHours != nil && *patch.NormHours != prev.NormHours {
		changes = append(changes, fmt.Sprintf("hours %.1fh → %.1fh", prev.NormHours, *patch.NormHours))
		cat = "plan"
		act = "plan_updated"
	}
	if patch.UnitSize != nil && *patch.UnitSize != prev.UnitSize {
		changes = append(changes, fmt.Sprintf("size %.1f → %.1f", prev.UnitSize, *patch.UnitSize))
		cat = "plan"
		act = "plan_updated"
	}
	if patch.PlannedStart != nil && *patch.PlannedStart != prev.PlannedStart {
		from := prev.PlannedStart
		if from == "" {
			from = "auto"
		}
		to := *patch.PlannedStart
		if to == "" {
			to = "auto"
		}
		changes = append(changes, fmt.Sprintf("start %s → %s", from, to))
		cat = "plan"
		act = "plan_updated"
	}
	if patch.DueDate != nil && *patch.DueDate != prev.DueDate {
		from := prev.DueDate
		if from == "" {
			from = "auto"
		}
		to := *patch.DueDate
		if to == "" {
			to = "auto"
		}
		changes = append(changes, fmt.Sprintf("due %s → %s", from, to))
		cat = "plan"
		act = "plan_updated"
	}
	if patch.Priority != nil && *patch.Priority != prev.Priority {
		changes = append(changes, fmt.Sprintf("priority P%d → P%d", prev.Priority, *patch.Priority))
		cat = "plan"
	}
	if patch.TaskStatus != nil && *patch.TaskStatus != prev.TaskStatus {
		changes = append(changes, fmt.Sprintf("status %s → %s", prev.TaskStatus, *patch.TaskStatus))
	}
	if patch.AssigneeName != nil && *patch.AssigneeName != prev.AssigneeName {
		to := *patch.AssigneeName
		if to == "" {
			to = "unassigned"
		}
		changes = append(changes, fmt.Sprintf("assignee → %s", to))
	}
	if patch.Title != nil && *patch.Title != prev.Title {
		changes = append(changes, fmt.Sprintf("renamed → «%s»", *patch.Title))
	}
	if len(changes) > 0 {
		title := prev.Title
		if patch.Title != nil && *patch.Title != "" {
			title = *patch.Title
		}
		_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
			TrackID:     trackID,
			ActorID:     actorID,
			ActorName:   actorName,
			Category:    cat,
			Action:      act,
			TargetID:    itemID,
			TargetTitle: title,
			Details:     strings.Join(changes, " · "),
		})
	}
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if patch.AssigneeID != nil && *patch.AssigneeID != "" && *patch.AssigneeID != actorID {
			_ = uc.repo.CreateNotification(bg, &domain.Notification{
				UserID:    *patch.AssigneeID,
				Kind:      "task_assigned",
				Title:     fmt.Sprintf("%s assigned «%s» to you", actorName, prev.Title),
				Body:      "Open the track to view task details",
				ActorName: actorName,
				TrackID:   trackID,
				ItemID:    itemID,
			})
		} else if patch.TaskStatus != nil && *patch.TaskStatus != "" {
			uc.notifyOtherParticipants(bg, trackID, actorID, actorName, "task_updated", fmt.Sprintf("%s moved «%s» → %s", actorName, prev.Title, *patch.TaskStatus), "", itemID, "")
		}
	}()
	return nil
}

func (uc *TrackUsecase) DeleteItem(ctx context.Context, trackID, itemID, actorID, actorName string) error {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, actorID)
	if err != nil {
		return err
	}
	if !domain.CanEditTrackRole(role) {
		return domain.ErrForbidden
	}
	prev, err := uc.repo.GetItem(ctx, trackID, itemID)
	if err != nil {
		return err
	}
	if err := uc.repo.DeleteItem(ctx, trackID, itemID); err != nil {
		return err
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     actorID,
		ActorName:   actorName,
		Category:    "item",
		Action:      "item_deleted",
		TargetID:    itemID,
		TargetTitle: prev.Title,
		Details:     prev.GroupName,
	})
	return nil
}

func (uc *TrackUsecase) UpdateProgress(ctx context.Context, trackID, itemID, userID, userName string, toPercent int, actualHours float64, comment, noteID, noteTitle string, revNum int, bundle []domain.BundleStep) (*domain.ProgressChange, error) {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, userID)
	if err != nil {
		return nil, err
	}
	if !domain.CanEditTrackRole(role) {
		return nil, domain.ErrForbidden
	}
	if toPercent < 0 || toPercent > 100 {
		return nil, domain.ErrInvalidInput
	}
	ch := &domain.ProgressChange{
		ID:          uuid.NewString(),
		TrackID:     trackID,
		ItemID:      itemID,
		UserID:      userID,
		UserName:    userName,
		ToPercent:   toPercent,
		ActualHours: actualHours,
		Comment:     strings.TrimSpace(comment),
		NoteID:      noteID,
		NoteTitle:   noteTitle,
		RevisionNum: revNum,
		CreatedAt:   time.Now().UTC(),
	}
	if err := uc.repo.UpdateProgress(ctx, ch, bundle); err != nil {
		return nil, err
	}
	details := fmt.Sprintf("%d%% → %d%%", ch.FromPercent, ch.ToPercent)
	if ch.ActualHours > 0 {
		details += fmt.Sprintf(" · %.1fh", ch.ActualHours)
	}
	if ch.Comment != "" {
		details += " · " + ch.Comment
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     userID,
		ActorName:   userName,
		Category:    "progress",
		Action:      "progress_updated",
		TargetID:    itemID,
		TargetTitle: ch.ItemTitle,
		Details:     details,
	})
	if ch.FromPercent != ch.ToPercent {
		go func() {
			bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			body := ch.Comment
			if body == "" {
				body = fmt.Sprintf("%d%% → %d%%", ch.FromPercent, ch.ToPercent)
			}
			uc.notifyOtherParticipants(bg, trackID, userID, userName, "progress", fmt.Sprintf("%s: %d%% → %d%% (%s)", userName, ch.FromPercent, ch.ToPercent, ch.ItemTitle), body, itemID, noteID)
		}()
	}
	return ch, nil
}

func (uc *TrackUsecase) ClaimTask(ctx context.Context, trackID, itemID, userID, userName, status string) error {
	role, err := uc.repo.GetParticipantRole(ctx, trackID, userID)
	if err != nil {
		return err
	}
	if !domain.CanEditTrackRole(role) {
		return domain.ErrForbidden
	}
	if status == "" {
		status = "in_progress"
	}
	prev, _ := uc.repo.GetItem(ctx, trackID, itemID)
	if err := uc.repo.ClaimTask(ctx, itemID, userID, userName, status); err != nil {
		return err
	}
	title := itemID
	if prev != nil {
		title = prev.Title
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     userID,
		ActorName:   userName,
		Category:    "item",
		Action:      "task_claimed",
		TargetID:    itemID,
		TargetTitle: title,
		Details:     "status: " + status,
	})
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		uc.notifyOtherParticipants(bg, trackID, userID, userName, "task_updated", fmt.Sprintf("%s claimed «%s»", userName, title), "Status: "+status, itemID, "")
	}()
	return nil
}

func (uc *TrackUsecase) InviteToTrack(ctx context.Context, trackID, inviterID, inviterName, identifier, role, message string) (*domain.TrackInvite, error) {
	inviterRole, err := uc.repo.GetParticipantRole(ctx, trackID, inviterID)
	if err != nil {
		return nil, err
	}
	if !domain.CanEditTrackRole(inviterRole) {
		return nil, domain.ErrForbidden
	}
	rawIdent := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(identifier), "@"))
	if len(rawIdent) < 3 {
		return nil, domain.ErrInvalidInput
	}
	targetUID, targetEmail, targetUsername, found := uc.repo.ResolveUserByLogin(ctx, rawIdent)
	storedTarget := rawIdent
	displayTarget := rawIdent
	if found {
		if targetEmail != "" {
			storedTarget = strings.ToLower(targetEmail)
		}
		if targetUsername != "" {
			displayTarget = "@" + targetUsername
		}
	}
	inviteRole := domain.NormalizeTrackRole(role)
	if inviteRole == "owner" {
		inviteRole = "admin"
	}
	if inviteRole == "admin" && !domain.IsAdminTrackRole(inviterRole) {
		inviteRole = "editor"
	}
	inv := &domain.TrackInvite{
		ID:           uuid.NewString(),
		TrackID:      trackID,
		InviterID:    inviterID,
		InviterName:  inviterName,
		InviteeEmail: storedTarget,
		Role:         inviteRole,
		Message:      strings.TrimSpace(message),
		Status:       "pending",
		CreatedAt:    time.Now().UTC(),
	}
	if err := uc.repo.CreateInvite(ctx, inv); err != nil {
		return nil, err
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     trackID,
		ActorID:     inviterID,
		ActorName:   inviterName,
		Category:    "member",
		Action:      "invite_sent",
		TargetID:    inv.ID,
		TargetTitle: displayTarget,
		Details:     fmt.Sprintf("role: %s", inviteRole),
	})
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		title := fmt.Sprintf("%s invited you to «%s» (%s)", inviterName, inv.TrackTitle, inviteRole)
		body := inv.Message
		if body == "" {
			body = "Click Accept to join and collaborate together"
		}
		_ = uc.repo.CreateNotification(bg, &domain.Notification{
			UserID:    targetUID,
			UserEmail: storedTarget,
			Kind:      "invite",
			Title:     title,
			Body:      body,
			ActorName: inviterName,
			TrackID:   trackID,
			InviteID:  inv.ID,
		})
	}()
	return inv, nil
}

func (uc *TrackUsecase) ListMyInvites(ctx context.Context, email, username string) ([]domain.TrackInvite, error) {
	return uc.repo.ListInvitesByEmail(ctx, strings.ToLower(email), strings.ToLower(username))
}

func (uc *TrackUsecase) RespondInvite(ctx context.Context, inviteID, email, username, userID, userName, action string) (*domain.TrackInvite, error) {
	if action != "accepted" && action != "declined" {
		return nil, domain.ErrInvalidInput
	}
	inv, err := uc.repo.RespondInvite(ctx, inviteID, strings.ToLower(email), strings.ToLower(username), userID, userName, action)
	if err != nil {
		return nil, err
	}
	_ = uc.repo.RecordTrackEvent(ctx, &domain.TrackEvent{
		TrackID:     inv.TrackID,
		ActorID:     userID,
		ActorName:   userName,
		Category:    "member",
		Action:      "invite_" + action,
		TargetID:    userID,
		TargetTitle: userName,
		Details:     fmt.Sprintf("%s · role: %s", email, inv.Role),
	})
	go func() {
		bg, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		kind := "invite_accepted"
		verb := "joined"
		if action == "declined" {
			kind = "invite_declined"
			verb = "declined the invite to"
		}
		_ = uc.repo.CreateNotification(bg, &domain.Notification{
			UserID:    inv.InviterID,
			Kind:      kind,
			Title:     fmt.Sprintf("%s %s «%s»", userName, verb, inv.TrackTitle),
			Body:      email,
			ActorName: userName,
			TrackID:   inv.TrackID,
			InviteID:  inv.ID,
		})
	}()
	return inv, nil
}

func (uc *TrackUsecase) RecentTeamHistory(ctx context.Context, teamID, userID string) ([]domain.ProgressChange, error) {
	return uc.repo.ListRecentTeamHistory(ctx, teamID, userID, 20)
}

func (uc *TrackUsecase) ListNotifications(ctx context.Context, userID, email string) ([]domain.Notification, error) {
	return uc.repo.ListNotifications(ctx, userID, email, 40)
}

func (uc *TrackUsecase) MarkNotificationRead(ctx context.Context, id, userID, email string) error {
	return uc.repo.MarkNotificationRead(ctx, id, userID, email)
}

func (uc *TrackUsecase) MarkAllNotificationsRead(ctx context.Context, userID, email string) error {
	return uc.repo.MarkAllNotificationsRead(ctx, userID, email)
}
